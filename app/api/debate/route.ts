import { PERFILES, RONDAS, validarConfig } from "@/lib/debate/perfiles"
import {
  clavesConfiguradas,
  ejecutarDebate,
  FalloIntegracion,
  log,
  modelos,
} from "@/lib/debate/servidor"

// Un debate completo puede tardar (4 turnos + DeepSeek en local).
export const maxDuration = 300

const perfilesDisponibles = () =>
  Object.values(PERFILES).map(({ id, nombre, descripcion }) => ({
    id,
    nombre,
    descripcion,
  }))

// GET /api/debate — perfiles disponibles y modelos configurados (sin claves).
export async function GET() {
  return Response.json({
    perfiles: perfilesDisponibles(),
    rondas: RONDAS,
    modelos: modelos(),
    claves_configuradas: clavesConfiguradas(),
  })
}

// POST /api/debate — valida, genera el debate OpenAI ↔ Mistral y lo modera DeepSeek.
export async function POST(req: Request) {
  const id = crypto.randomUUID().slice(0, 8)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    log(
      id,
      "✗ validación: el body no es JSON. No se contacta con ningún modelo."
    )
    return errorValidacion(["El body debe ser JSON válido."])
  }

  const v = validarConfig(body)
  if (!v.ok) {
    log(
      id,
      `✗ validación: ${v.errores.join(" | ")} → No se contacta con ningún modelo.`
    )
    return errorValidacion(v.errores)
  }

  const { pregunta, perfiles, rondas, inicia } = v.config
  const stream = (body as { stream?: unknown }).stream === true
  log(
    id,
    `petición: «${pregunta.slice(0, 80)}» openai=${perfiles.openai} mistral=${perfiles.mistral} rondas=${rondas} inicia=${inicia}${stream ? " (stream)" : ""}`
  )

  if (stream) return debateEnStream(v.config, id, req.signal)

  try {
    const resultado = await ejecutarDebate(v.config, id, req.signal)
    log(id, `✓ debate completado en ${resultado.duracion_ms} ms`)
    return Response.json({ ok: true, ...resultado })
  } catch (e) {
    if (e instanceof FalloIntegracion) {
      return Response.json(
        { ok: false, id, error: e.toJSON(), turnos: e.turnos },
        { status: e.status }
      )
    }
    log(id, `✗ error inesperado: ${(e as Error).message}`)
    return Response.json(
      {
        ok: false,
        id,
        error: { fase: "servidor", mensaje: "Error interno del servidor." },
      },
      { status: 500 }
    )
  }
}

/**
 * Con "stream": true la respuesta es NDJSON (un objeto JSON por línea), para que
 * la interfaz muestre cada intervención mientras DeepSeek prepara la síntesis:
 *   {"tipo":"turno","turno":{...}}           una por intervención
 *   {"tipo":"moderando","modelo":"..."}      empieza la moderación
 *   {"tipo":"fin","resultado":{...}}         mismo JSON que sin stream
 *   {"tipo":"error","status":503,"error":{...},"turnos":[...]}
 * La validación se hace antes: una entrada inválida sigue devolviendo 400.
 */
function debateEnStream(
  cfg: Parameters<typeof ejecutarDebate>[0],
  id: string,
  signal: AbortSignal
) {
  const enc = new TextEncoder()
  const cuerpo = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enviar = (o: unknown) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(o) + "\n"))
        } catch {}
      }
      try {
        const resultado = await ejecutarDebate(cfg, id, signal, enviar)
        log(id, `✓ debate completado en ${resultado.duracion_ms} ms`)
        enviar({ tipo: "fin", resultado: { ok: true, ...resultado } })
      } catch (e) {
        if (e instanceof FalloIntegracion) {
          enviar({
            tipo: "error",
            status: e.status,
            error: e.toJSON(),
            turnos: e.turnos,
          })
        } else {
          log(id, `✗ error inesperado: ${(e as Error).message}`)
          enviar({
            tipo: "error",
            status: 500,
            error: { fase: "servidor", mensaje: "Error interno del servidor." },
          })
        }
      } finally {
        try {
          controller.close()
        } catch {}
      }
    },
  })
  return new Response(cuerpo, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  })
}

function errorValidacion(detalles: string[]) {
  return Response.json(
    {
      ok: false,
      error: {
        fase: "validacion",
        tipo: "entrada_invalida",
        mensaje:
          "Configuración del debate no válida. No se ha contactado con ningún modelo.",
        detalles,
      },
      perfiles_disponibles: Object.keys(PERFILES),
    },
    { status: 400 }
  )
}
