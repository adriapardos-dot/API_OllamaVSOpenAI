import { defaultProviderId, isProviderId } from "./providers"
import type { AgentEvent, ChatMessage, ProviderId } from "./types"

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

export interface ChatRequest {
  messages: ChatMessage[]
  provider: ProviderId
  model?: string
  think: boolean
  maxTokens?: number
  stream: boolean
}

const ROLES = new Set(["user", "assistant", "system", "tool"])

/**
 * Body aceptado:
 * {
 *   "message": "texto"            // atajo para un solo mensaje de usuario
 *   "messages": [{role, content}] // o historial completo
 *   "provider": "ollama" | "deepseek",
 *   "model": "deepseek-r1:8b",
 *   "think": false,
 *   "max_tokens": 2048,       // tope por llamada al modelo (incluye razonamiento)
 *   "stream": false
 * }
 */
export async function parseChatRequest(req: Request): Promise<ChatRequest> {
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    throw new HttpError(400, "El body debe ser JSON válido.")
  }
  if (!body || typeof body !== "object") {
    throw new HttpError(400, "El body debe ser un objeto JSON.")
  }

  const messages: ChatMessage[] = []
  if (Array.isArray(body.messages)) {
    for (const m of body.messages as Record<string, unknown>[]) {
      if (!m || !ROLES.has(m.role as string) || typeof m.content !== "string") {
        throw new HttpError(
          400,
          "Cada mensaje necesita 'role' (user|assistant|system|tool) y 'content' (string)."
        )
      }
      messages.push(m as unknown as ChatMessage)
    }
  }
  if (typeof body.message === "string" && body.message.trim()) {
    messages.push({ role: "user", content: body.message })
  }
  if (!messages.some((m) => m.role === "user")) {
    throw new HttpError(400, "Envía 'message' (string) o 'messages' (array).")
  }

  if (body.provider !== undefined && !isProviderId(body.provider)) {
    throw new HttpError(400, "'provider' debe ser 'ollama' o 'deepseek'.")
  }

  return {
    messages,
    provider: (body.provider as ProviderId) ?? defaultProviderId(),
    model:
      typeof body.model === "string" && body.model ? body.model : undefined,
    think: body.think === true,
    maxTokens:
      typeof body.max_tokens === "number" && body.max_tokens > 0
        ? Math.floor(body.max_tokens)
        : undefined,
    stream: body.stream === true,
  }
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) {
    return Response.json({ error: e.message }, { status: e.status })
  }
  const msg = e instanceof Error ? e.message : String(e)
  return Response.json({ error: msg }, { status: 502 })
}

/**
 * Ejecuta `run` y transmite sus eventos como Server-Sent Events.
 * Cada evento: `event: <tipo>\ndata: <json>\n\n`. Termina con `event: end`.
 */
export function sseResponse(
  signal: AbortSignal,
  run: (emit: (e: AgentEvent) => void) => Promise<unknown>
) {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      const send = (event: string, data: unknown) => {
        if (closed) return
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          )
        } catch {
          closed = true
        }
      }
      try {
        const result = await run((e) => send(e.type, e))
        send("end", result)
      } catch (e) {
        if (!signal.aborted) {
          send("error", { type: "error", message: (e as Error).message })
        }
      } finally {
        closed = true
        try {
          controller.close()
        } catch {}
      }
    },
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
