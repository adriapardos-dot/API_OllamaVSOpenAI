import "server-only"

import { type ChatMsg, esPerfil, type Participante } from "./perfiles"
import { FalloIntegracion, log, streamTurno } from "./servidor"

const MAX_MENSAJES = 20
const MAX_CARACTERES = 8000

/**
 * POST /api/openai y /api/mistral — genera UNA intervención en streaming.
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

  const perfil = body.perfil as Parameters<typeof streamTurno>[2]
  log(id, `→ ${parte} turno en streaming (perfil ${perfil})`)
  try {
    const stream = await streamTurno(
      parte,
      msgs as ChatMsg[],
      perfil,
      req.signal
    )
    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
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
