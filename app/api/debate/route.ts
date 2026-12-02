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
  log(
    id,
    `petición: «${pregunta.slice(0, 80)}» openai=${perfiles.openai} mistral=${perfiles.mistral} rondas=${rondas} inicia=${inicia}`
  )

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
