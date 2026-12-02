import "server-only"

import {
  type ChatMsg,
  esPerfil,
  type Participante,
  type PerfilId,
} from "./perfiles"
import { FalloIntegracion, generarTurno, log } from "./servidor"

const MAX_MENSAJES = 20
const MAX_CARACTERES = 8000

/**
 * POST /api/openai y /api/mistral — genera UNA intervención y la devuelve en JSON:
 *   { "modelo": "mistral", "personalidad": "esceptica", "texto": "…", "expresion": "wary" }
 * "texto" y "expresion" los genera el modelo; "modelo" y "personalidad" los
 * añade el servidor. Si la expresión no es del catálogo se usa "idle".
 * Body: { "perfil": "analitica", "messages": [{ "role": "user", "content": "…" }] }
 *
 * La usa el modo "navegador" (Vercel): el navegador orquesta el debate, pero
 * las claves de OpenAI y Mistral nunca salen del servidor. El prompt de
 * sistema lo pone el servidor a partir del perfil, así que el cliente no
 * puede sustituirlo.
 */
export async function manejarTurno(parte: Participante, req: Request) {
  const id = crypto.randomUUID().slice(0, 8)
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return error400(["El body debe ser JSON válido."])
  }

  const errores: string[] = []
  if (!esPerfil(body?.perfil)) errores.push("'perfil' desconocido o ausente.")
  const msgs = body?.messages
  if (
    !Array.isArray(msgs) ||
    msgs.length === 0 ||
    msgs.length > MAX_MENSAJES ||
    !msgs.every(
      (m: ChatMsg) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.length <= MAX_CARACTERES
    ) ||
    msgs.at(-1).role !== "user"
  ) {
    errores.push(
      `'messages' debe ser una lista de 1 a ${MAX_MENSAJES} mensajes {role: user|assistant, content} que termine en 'user'.`
    )
  }
  if (errores.length) {
    log(id, `✗ ${parte}: validación (${errores.join(" | ")})`)
    return error400(errores)
  }

  const perfil = body.perfil as PerfilId
  log(id, `→ ${parte} turno (perfil ${perfil})`)
  try {
    const r = await generarTurno(parte, msgs as ChatMsg[], perfil, req.signal)
    log(
      id,
      `← ${parte} OK, expresion=${r.expresion}${r.expresion_recibida ? ` (recibida "${r.expresion_recibida}" no válida → idle)` : ""}`
    )
    return Response.json({
      modelo: parte,
      personalidad: perfil,
      texto: r.texto,
      expresion: r.expresion,
      destacados: r.destacados,
      modelo_api: r.modelo,
    })
  } catch (e) {
    const f =
      e instanceof FalloIntegracion
        ? e
        : new FalloIntegracion(parte, "http", (e as Error).message)
    log(id, `✗ ${parte} falló [${f.tipo}]: ${f.message}`)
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
        mensaje: "Petición no válida.",
        detalles,
      },
    },
    { status: 400 }
  )
}
