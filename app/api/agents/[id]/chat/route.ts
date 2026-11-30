import type { NextRequest } from "next/server"

import { agents, getAgent } from "@/lib/ai/agents"
import {
  errorResponse,
  HttpError,
  parseChatRequest,
  sseResponse,
} from "@/lib/ai/http"
import { runAgent } from "@/lib/ai/runner"

// POST /api/agents/:id/chat — conversa con un agente.
// Con "stream": true responde con Server-Sent Events.
export async function POST(
  req: NextRequest,
  ctx: RouteContext<"/api/agents/[id]/chat">
) {
  try {
    const { id } = await ctx.params
    if (!getAgent(id)) {
      throw new HttpError(
        404,
        `Agente '${id}' no existe. Disponibles: ${Object.keys(agents).join(", ")}`
      )
    }
    const body = await parseChatRequest(req)
    const options = {
      agentId: id,
      messages: body.messages,
      provider: body.provider,
      model: body.model,
      think: body.think,
      maxTokens: body.maxTokens,
      signal: req.signal,
    }

    if (body.stream) {
      return sseResponse(req.signal, (emit) => runAgent({ ...options, emit }))
    }
    return Response.json(await runAgent(options))
  } catch (e) {
    return errorResponse(e)
  }
}
