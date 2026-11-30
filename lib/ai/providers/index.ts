import type { Provider, ProviderId } from "../types"
import { deepseek } from "./deepseek"
import { ollama } from "./ollama"

export const providers: Record<ProviderId, Provider> = { ollama, deepseek }

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === "string" && v in providers
}

/** Proveedor por defecto: DEFAULT_PROVIDER o, si no, Ollama (local). */
export function defaultProviderId(): ProviderId {
  const env = process.env.DEFAULT_PROVIDER
  return isProviderId(env) ? env : "ollama"
}
