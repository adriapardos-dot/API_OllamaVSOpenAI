import { esPerfil, type PerfilId } from "@/lib/debate/perfiles"
import {
  FalloIntegracion,
  log,
  MAX_TEXTO_VOZ,
  type QuienVoz,
  sintetizarVoz,
} from "@/lib/debate/servidor"

const QUIENES: QuienVoz[] = ["openai", "mistral", "moderadora"]

// POST /api/voz — { "texto": "…", "quien": "openai" | "mistral" | "moderadora", "perfil"?: "creativa" }
// Devuelve audio/mpeg. La voz la genera OpenAI (gpt-4o-mini-tts) desde el servidor.
export async function POST(req: Request) {
  const id = crypto.randomUUID().slice(0, 8)
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return error400(["El body debe ser JSON válido."])
  }
  const texto = typeof body.texto === "string" ? body.texto.trim() : ""
  const errores: string[] = []
  if (!texto) errores.push("'texto' es obligatorio.")
  if (texto.length > MAX_TEXTO_VOZ)
    errores.push(`'texto' no puede superar ${MAX_TEXTO_VOZ} caracteres.`)
  if (!QUIENES.includes(body.quien as QuienVoz))
    errores.push(`'quien' debe ser uno de: ${QUIENES.join(", ")}.`)
  if (body.perfil !== undefined && !esPerfil(body.perfil))
    errores.push("'perfil' desconocido.")
  if (errores.length) return error400(errores)

  const quien = body.quien as QuienVoz
  log(id, `→ voz      ${quien} (${texto.length} caracteres)`)
  try {
    const res = await sintetizarVoz(
      texto,
      quien,
      body.perfil as PerfilId | undefined,
      req.signal
    )
    log(id, `← voz      OK`)
    return new Response(res.body, {
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    })
  } catch (e) {
    const f =
      e instanceof FalloIntegracion
        ? e
        : new FalloIntegracion("openai", "http", (e as Error).message)
    log(id, `✗ voz falló [${f.tipo}]: ${f.message}`)
    return Response.json({ ok: false, error: f.toJSON() }, { status: f.status })
  }
}

function error400(detalles: string[]) {
  return Response.json(
    {
      ok: false,
      error: {
        fase: "validacion",
        tipo: "entrada_invalida",
        mensaje: "Petición de voz no válida.",
        detalles,
      },
    },
    { status: 400 }
  )
}
