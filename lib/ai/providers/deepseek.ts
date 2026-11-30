import { errorText, readLines } from "../stream"
import type {
  ChatMessage,
  ChatParams,
  ChatResult,
  Provider,
  ToolCall,
} from "../types"

// API cloud de DeepSeek (compatible con OpenAI). Necesita DEEPSEEK_API_KEY.

const baseUrl = () =>
  (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(
    /\/$/,
    ""
  )
const apiKey = () => process.env.DEEPSEEK_API_KEY || ""

interface OpenAIDelta {
  content?: string | null
  reasoning_content?: string | null
  tool_calls?: {
    index: number
    id?: string
    function?: { name?: string; arguments?: string }
  }[]
}

function toOpenAIMessage(m: ChatMessage) {
  if (m.role === "tool") {
    return { role: "tool", tool_call_id: m.tool_call_id, content: m.content }
  }
  if (m.role === "assistant" && m.tool_calls?.length) {
    return {
      role: "assistant",
      content: m.content || null,
      tool_calls: m.tool_calls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: JSON.stringify(c.arguments) },
      })),
    }
  }
  return { role: m.role, content: m.content }
}

export const deepseek: Provider = {
  id: "deepseek",
  get defaultModel() {
    return process.env.DEEPSEEK_MODEL || "deepseek-chat"
  },

  async chat(params: ChatParams, onDelta): Promise<ChatResult> {
    if (!apiKey()) {
      throw new Error(
        "DeepSeek: falta DEEPSEEK_API_KEY en .env.local (o usa provider: 'ollama')"
      )
    }
    // En DeepSeek el razonamiento depende del modelo (deepseek-reasoner).
    const model =
      params.think && params.model === "deepseek-chat"
        ? "deepseek-reasoner"
        : params.model

    const res = await fetch(`${baseUrl()}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey()}`,
      },
      signal: params.signal,
      body: JSON.stringify({
        model,
        stream: true,
        stream_options: { include_usage: true },
        messages: params.messages.map(toOpenAIMessage),
        tools: params.tools?.length
          ? params.tools.map((t) => ({ type: "function", function: t }))
          : undefined,
        temperature: params.temperature,
        max_tokens: params.maxTokens,
      }),
    })
    if (!res.ok || !res.body) {
      throw new Error(`DeepSeek: ${await errorText(res)}`)
    }

    const result: ChatResult = { content: "", thinking: "", tool_calls: [] }
    const partial: { id: string; name: string; args: string }[] = []

    for await (const line of readLines(res.body)) {
      if (!line.startsWith("data:")) continue
      const data = line.slice(5).trim()
      if (data === "[DONE]") break
      const chunk = JSON.parse(data) as {
        choices?: { delta?: OpenAIDelta }[]
        usage?: { prompt_tokens: number; completion_tokens: number }
      }
      if (chunk.usage) result.usage = chunk.usage
      const delta = chunk.choices?.[0]?.delta
      if (!delta) continue
      if (delta.reasoning_content) {
        result.thinking += delta.reasoning_content
        onDelta?.({ thinking: delta.reasoning_content })
      }
      if (delta.content) {
        result.content += delta.content
        onDelta?.({ content: delta.content })
      }
      for (const tc of delta.tool_calls ?? []) {
        const p = (partial[tc.index] ??= { id: "", name: "", args: "" })
        if (tc.id) p.id = tc.id
        if (tc.function?.name) p.name += tc.function.name
        if (tc.function?.arguments) p.args += tc.function.arguments
      }
    }

    result.tool_calls = partial.filter(Boolean).map((p, i): ToolCall => {
      let args: Record<string, unknown> = {}
      try {
        args = p.args ? JSON.parse(p.args) : {}
      } catch {
        args = { input: p.args }
      }
      return { id: p.id || `call_${i + 1}`, name: p.name, arguments: args }
    })
    return result
  },

  async listModels() {
    if (!apiKey()) return []
    const res = await fetch(`${baseUrl()}/models`, {
      headers: { Authorization: `Bearer ${apiKey()}` },
      cache: "no-store",
    })
    if (!res.ok) throw new Error(`DeepSeek: ${await errorText(res)}`)
    const data = (await res.json()) as { data: { id: string }[] }
    return data.data.map((m) => m.id)
  },

  async health() {
    if (!apiKey()) {
      return { ok: false, detail: "No configurado (falta DEEPSEEK_API_KEY)" }
    }
    try {
      const models = await this.listModels()
      return { ok: true, detail: `Conectado. Modelos: ${models.join(", ")}` }
    } catch (e) {
      return { ok: false, detail: (e as Error).message }
    }
  },
}
