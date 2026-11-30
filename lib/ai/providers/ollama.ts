import { errorText, readLines } from "../stream"
import type {
  ChatMessage,
  ChatParams,
  ChatResult,
  Provider,
  ToolCall,
} from "../types"

// Usa la API nativa de Ollama (/api/chat), que devuelve "thinking" separado
// y las tool_calls con los argumentos ya como objeto.

const baseUrl = () =>
  (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "")

interface OllamaChunk {
  message?: {
    content?: string
    thinking?: string
    tool_calls?: {
      id?: string
      function: { name: string; arguments: Record<string, unknown> | string }
    }[]
  }
  done?: boolean
  prompt_eval_count?: number
  eval_count?: number
  error?: string
}

function toOllamaMessage(m: ChatMessage) {
  if (m.role === "tool") {
    return { role: "tool", content: m.content, tool_name: m.name }
  }
  if (m.role === "assistant" && m.tool_calls?.length) {
    return {
      role: "assistant",
      content: m.content,
      tool_calls: m.tool_calls.map((c) => ({
        function: { name: c.name, arguments: c.arguments },
      })),
    }
  }
  return { role: m.role, content: m.content }
}

function parseArgs(a: Record<string, unknown> | string) {
  if (typeof a !== "string") return a ?? {}
  try {
    return JSON.parse(a) as Record<string, unknown>
  } catch {
    return { input: a }
  }
}

export const ollama: Provider = {
  id: "ollama",
  get defaultModel() {
    return process.env.OLLAMA_MODEL || "deepseek-r1:8b"
  },

  async chat(params: ChatParams, onDelta): Promise<ChatResult> {
    const res = await fetch(`${baseUrl()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: params.signal,
      body: JSON.stringify({
        model: params.model,
        stream: true,
        think: params.think ?? false,
        messages: params.messages.map(toOllamaMessage),
        tools: params.tools?.length
          ? params.tools.map((t) => ({ type: "function", function: t }))
          : undefined,
        options: {
          temperature: params.temperature,
          // Ventana de contexto (Ollama usa 4096 por defecto, poco para agentes).
          num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 8192,
          // Tope de tokens generados (incluye razonamiento): evita bucles largos.
          num_predict: params.maxTokens,
        },
      }),
    })
    if (!res.ok || !res.body) {
      throw new Error(`Ollama: ${await errorText(res)}`)
    }

    const result: ChatResult = { content: "", thinking: "", tool_calls: [] }
    for await (const line of readLines(res.body)) {
      const chunk = JSON.parse(line) as OllamaChunk
      if (chunk.error) throw new Error(`Ollama: ${chunk.error}`)
      const msg = chunk.message
      if (msg?.thinking) {
        result.thinking += msg.thinking
        onDelta?.({ thinking: msg.thinking })
      }
      if (msg?.content) {
        result.content += msg.content
        onDelta?.({ content: msg.content })
      }
      for (const tc of msg?.tool_calls ?? []) {
        const call: ToolCall = {
          id: tc.id || `call_${result.tool_calls.length + 1}`,
          name: tc.function.name,
          arguments: parseArgs(tc.function.arguments),
        }
        result.tool_calls.push(call)
      }
      if (chunk.done) {
        result.usage = {
          prompt_tokens: chunk.prompt_eval_count,
          completion_tokens: chunk.eval_count,
        }
      }
    }
    return result
  },

  async listModels() {
    const res = await fetch(`${baseUrl()}/api/tags`, { cache: "no-store" })
    if (!res.ok) throw new Error(`Ollama: ${await errorText(res)}`)
    const data = (await res.json()) as { models: { name: string }[] }
    return data.models.map((m) => m.name)
  },

  async health() {
    try {
      const models = await this.listModels()
      const has = models.includes(this.defaultModel)
      return {
        ok: has,
        detail: has
          ? `Conectado a ${baseUrl()} (modelo ${this.defaultModel} disponible)`
          : `Conectado a ${baseUrl()}, pero falta el modelo ${this.defaultModel}. Ejecuta: ollama pull ${this.defaultModel}`,
      }
    } catch (e) {
      return {
        ok: false,
        detail: `No se pudo conectar con Ollama en ${baseUrl()}: ${(e as Error).message}`,
      }
    }
  },
}
