// Tipos comunes a todos los proveedores (Ollama local y DeepSeek cloud).

export type Role = "system" | "user" | "assistant" | "tool"

export interface ToolCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

export interface ChatMessage {
  role: Role
  content: string
  /** Solo en mensajes del asistente que piden ejecutar herramientas. */
  tool_calls?: ToolCall[]
  /** Solo en mensajes "tool": a qué llamada responde. */
  tool_call_id?: string
  /** Solo en mensajes "tool": nombre de la herramienta. */
  name?: string
}

export interface ToolDefinition {
  name: string
  description: string
  /** JSON Schema de los parámetros. */
  parameters: Record<string, unknown>
}

export interface ChatParams {
  model: string
  messages: ChatMessage[]
  tools?: ToolDefinition[]
  /** Activar razonamiento ("thinking") si el modelo lo soporta. */
  think?: boolean
  temperature?: number
  /** Máximo de tokens a generar por llamada (incluye el razonamiento). */
  maxTokens?: number
  signal?: AbortSignal
}

export interface ChatDelta {
  content?: string
  thinking?: string
}

export interface ChatResult {
  content: string
  thinking: string
  tool_calls: ToolCall[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

export interface Provider {
  id: ProviderId
  defaultModel: string
  /** Devuelve la respuesta completa; si se pasa onDelta, va emitiendo trozos. */
  chat(
    params: ChatParams,
    onDelta?: (d: ChatDelta) => void
  ): Promise<ChatResult>
  listModels(): Promise<string[]>
  health(): Promise<{ ok: boolean; detail: string }>
}

export type ProviderId = "ollama" | "deepseek"

/** Eventos que emite un agente mientras trabaja (se envían por SSE). */
export type AgentEvent =
  | { type: "start"; agent: string; provider: ProviderId; model: string }
  | { type: "thinking"; agent: string; delta: string }
  | { type: "content"; agent: string; delta: string }
  | { type: "tool_call"; agent: string; call: ToolCall }
  | {
      type: "tool_result"
      agent: string
      id: string
      name: string
      result: string
    }
  | { type: "done"; agent: string; result: AgentRunResult }
  | { type: "error"; message: string }

export interface AgentStep {
  agent: string
  tool: string
  arguments: Record<string, unknown>
  result: string
}

export interface AgentRunResult {
  agent: string
  provider: ProviderId
  model: string
  reply: string
  thinking: string
  steps: AgentStep[]
  /** Aviso si no hubo respuesta final (p. ej. se agotó max_tokens). */
  warning?: string
  messages: ChatMessage[]
}
