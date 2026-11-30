import { getAgent } from "./agents"
import {
  parseToolCalls,
  resolveToolMode,
  toolResultMessage,
  toolsPrompt,
} from "./prompt-tools"
import { providers } from "./providers"
import { tools, type ToolContext } from "./tools"
import type {
  AgentEvent,
  AgentRunResult,
  AgentStep,
  ChatMessage,
  ProviderId,
} from "./types"

export interface RunAgentOptions {
  agentId: string
  messages: ChatMessage[]
  provider: ProviderId
  model?: string
  think?: boolean
  maxTokens?: number
  signal?: AbortSignal
  emit?: (e: AgentEvent) => void
  depth?: number
  /** Máximo de rondas modelo→herramientas antes de forzar respuesta. */
  maxSteps?: number
}

/** Los modelos R1 a veces dejan <think>…</think> dentro del contenido. */
function splitThink(text: string): { content: string; thinking: string } {
  const m = /^\s*<think>([\s\S]*?)<\/think>\s*/.exec(text)
  return m
    ? { content: text.slice(m[0].length), thinking: m[1].trim() }
    : { content: text, thinking: "" }
}

/**
 * Bucle de agente: llama al modelo, ejecuta las herramientas que pida,
 * le devuelve los resultados y repite hasta obtener una respuesta final.
 */
export async function runAgent(opts: RunAgentOptions): Promise<AgentRunResult> {
  const agent = getAgent(opts.agentId)
  if (!agent) throw new Error(`Agente desconocido: ${opts.agentId}`)

  const provider = providers[opts.provider]
  const model = opts.model || provider.defaultModel
  const think = opts.think ?? false
  const maxTokens = opts.maxTokens ?? (Number(process.env.MAX_TOKENS) || 2048)
  const emit = opts.emit ?? (() => {})
  const depth = opts.depth ?? 0
  const maxSteps = opts.maxSteps ?? 6

  const agentTools = agent.tools.map((n) => tools[n]).filter(Boolean)
  const toolDefs = agentTools.map((t) => t.definition)
  // "native": tool_calls de la API. "prompt": etiquetas <tool_call> en el texto.
  const toolMode = resolveToolMode(opts.provider, model)
  const usePromptTools = toolMode === "prompt" && toolDefs.length > 0
  const ctx: ToolContext = {
    provider: opts.provider,
    model,
    think,
    maxTokens,
    signal: opts.signal,
    emit,
    depth,
  }

  const messages: ChatMessage[] = [
    {
      role: "system",
      content: agent.system + (usePromptTools ? toolsPrompt(toolDefs) : ""),
    },
    ...opts.messages.filter((m) => m.role !== "system"),
  ]
  const steps: AgentStep[] = []
  let thinking = ""
  let reply = ""

  emit({ type: "start", agent: agent.id, provider: opts.provider, model })

  for (let step = 0; step < maxSteps; step++) {
    const lastStep = step === maxSteps - 1
    const res = await provider.chat(
      {
        model,
        messages,
        // En la última ronda no ofrecemos herramientas: obliga a responder.
        tools: lastStep || usePromptTools ? undefined : toolDefs,
        think,
        maxTokens,
        temperature: agent.temperature,
        signal: opts.signal,
      },
      (d) => {
        if (d.thinking)
          emit({ type: "thinking", agent: agent.id, delta: d.thinking })
        if (d.content)
          emit({ type: "content", agent: agent.id, delta: d.content })
      }
    )

    const split = splitThink(res.content)
    thinking += [res.thinking, split.thinking].filter(Boolean).join("\n")
    let calls = res.tool_calls.filter((c) => tools[c.name])
    let text = split.content
    if (usePromptTools) {
      const parsed = parseToolCalls(split.content, agent.tools)
      calls = lastStep ? [] : parsed.calls.filter((c) => tools[c.name])
      text = calls.length ? split.content : parsed.rest
    }

    messages.push({
      role: "assistant",
      content: text,
      tool_calls: calls.length && !usePromptTools ? calls : undefined,
    })

    if (!calls.length) {
      reply = text.trim()
      break
    }

    for (const call of calls) {
      emit({ type: "tool_call", agent: agent.id, call })
      let result: string
      try {
        result = agent.tools.includes(call.name)
          ? await tools[call.name].execute(call.arguments, ctx)
          : `Error: el agente no tiene permiso para usar '${call.name}'.`
      } catch (e) {
        result = `Error ejecutando ${call.name}: ${(e as Error).message}`
      }
      steps.push({
        agent: agent.id,
        tool: call.name,
        arguments: call.arguments,
        result,
      })
      emit({
        type: "tool_result",
        agent: agent.id,
        id: call.id,
        name: call.name,
        result,
      })
      messages.push(
        usePromptTools
          ? { role: "user", content: toolResultMessage(call.name, result) }
          : {
              role: "tool",
              content: result,
              tool_call_id: call.id,
              name: call.name,
            }
      )
    }
  }

  const result: AgentRunResult = {
    warning: reply
      ? undefined
      : `El modelo no dio respuesta final (probablemente agotó max_tokens=${maxTokens} razonando). Sube "max_tokens" o simplifica la pregunta.`,
    agent: agent.id,
    provider: opts.provider,
    model,
    reply,
    thinking,
    steps,
    messages: messages.filter((m) => m.role !== "system"),
  }
  emit({ type: "done", agent: agent.id, result })
  return result
}
