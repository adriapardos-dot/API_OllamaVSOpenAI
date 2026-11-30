import type { NextRequest } from "next/server"

import { getAgent } from "@/lib/ai/agents"
import {
  errorResponse,
  HttpError,
  parseChatRequest,
  sseResponse,
} from "@/lib/ai/http"
import { runAgent } from "@/lib/ai/runner"
import type { AgentEvent, AgentRunResult } from "@/lib/ai/types"

// POST /api/equipo — flujo multiagente fijo:
//   1. planificador  → crea un plan
//   2. ejecutor      → resuelve la tarea siguiendo el plan ("asistente" por defecto)
//   3. revisor       → revisa y entrega la versión final
// Body: igual que /api/agents/:id/chat, más "ejecutor" opcional.
export async function POST(req: NextRequest) {
  try {
    const raw = (await req
      .clone()
      .json()
      .catch(() => ({}))) as {
      ejecutor?: unknown
    }
    const ejecutor =
      typeof raw.ejecutor === "string" ? raw.ejecutor : "asistente"
    if (!getAgent(ejecutor) || ejecutor === "orquestador") {
      throw new HttpError(400, `'ejecutor' no válido: ${ejecutor}`)
    }
    const body = await parseChatRequest(req)
    const tarea = body.messages.filter((m) => m.role === "user").at(-1)!.content
    const base = {
      provider: body.provider,
      model: body.model,
      think: body.think,
      maxTokens: body.maxTokens,
      signal: req.signal,
    }

    const run = async (emit?: (e: AgentEvent) => void) => {
      const plan = await runAgent({
        ...base,
        emit,
        agentId: "planificador",
        messages: [{ role: "user", content: tarea }],
      })
      const borrador = await runAgent({
        ...base,
        emit,
        agentId: ejecutor,
        messages: [
          {
            role: "user",
            content: `Tarea:\n${tarea}\n\nSigue este plan:\n${plan.reply}\n\nResuelve la tarea.`,
          },
        ],
      })
      const final = await runAgent({
        ...base,
        emit,
        agentId: "revisor",
        messages: [
          {
            role: "user",
            content: `Tarea:\n${tarea}\n\nBorrador:\n${borrador.reply}\n\nEntrega la versión final.`,
          },
        ],
      })
      const pasos: Record<string, AgentRunResult> = {
        planificador: plan,
        [ejecutor]: borrador,
        revisor: final,
      }
      return {
        reply: final.reply,
        provider: final.provider,
        model: final.model,
        pasos: Object.fromEntries(
          Object.entries(pasos).map(([k, r]) => [
            k,
            { reply: r.reply, thinking: r.thinking, steps: r.steps },
          ])
        ),
      }
    }

    if (body.stream) return sseResponse(req.signal, run)
    return Response.json(await run())
  } catch (e) {
    return errorResponse(e)
  }
}
