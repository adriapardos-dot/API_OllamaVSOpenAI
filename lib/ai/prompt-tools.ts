// Modo de herramientas "por prompt": para modelos que no emiten tool_calls
// nativas (como deepseek-r1 en Ollama). Las herramientas se describen en el
// prompt de sistema y el modelo las invoca escribiendo:
//   <tool_call>{"name": "...", "arguments": {...}}</tool_call>

import type { ProviderId, ToolCall, ToolDefinition } from "./types"

export type ToolMode = "native" | "prompt"

export function resolveToolMode(provider: ProviderId, model: string): ToolMode {
  const env = process.env.TOOL_MODE
  if (env === "native" || env === "prompt") return env
  return provider === "ollama" && /deepseek-r1/i.test(model)
    ? "prompt"
    : "native"
}

interface SchemaProp {
  type?: string
  description?: string
  enum?: string[]
}

export function toolsPrompt(defs: ToolDefinition[]): string {
  const lines = defs.map((d) => {
    const props = (d.parameters.properties ?? {}) as Record<string, SchemaProp>
    const required = (d.parameters.required ?? []) as string[]
    const params = Object.entries(props)
      .map(([k, p]) => {
        const opt = required.includes(k) ? "" : "?"
        const en = p.enum ? ` (uno de: ${p.enum.join(", ")})` : ""
        return `    - ${k}${opt}: ${p.type ?? "string"}${en}${p.description ? ` — ${p.description}` : ""}`
      })
      .join("\n")
    return `- ${d.name}: ${d.description}${params ? `\n  Parámetros:\n${params}` : ""}`
  })
  return `

## Herramientas
Puedes usar estas herramientas:
${lines.join("\n")}

Para usar una herramienta responde ÚNICAMENTE con una línea así (JSON válido) y nada más:
<tool_call>{"name": "NOMBRE", "arguments": {"param": "valor"}}</tool_call>
Recibirás el resultado en un mensaje <tool_result>. Después da la respuesta final al usuario
en texto normal, sin etiquetas <tool_call>. No inventes resultados de herramientas.`
}

/** Extrae el primer objeto JSON balanceado a partir de `start`. */
function extractJson(text: string, start: number): string | null {
  const open = text.indexOf("{", start)
  if (open < 0) return null
  let depth = 0
  let inStr = false
  for (let i = open; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (ch === "\\") i++
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === "{") depth++
    else if (ch === "}" && --depth === 0) return text.slice(open, i + 1)
  }
  return null
}

function toCall(json: string, id: number): ToolCall | null {
  try {
    const obj = JSON.parse(json) as {
      name?: string
      arguments?: Record<string, unknown> | string
    }
    if (typeof obj.name !== "string" || !obj.name) return null
    const args =
      typeof obj.arguments === "string"
        ? (JSON.parse(obj.arguments) as Record<string, unknown>)
        : (obj.arguments ?? {})
    return { id: `call_${id}`, name: obj.name, arguments: args }
  } catch {
    return null // JSON inválido: se ignora esa llamada.
  }
}

/**
 * Busca llamadas a herramientas en el texto del modelo. Acepta el formato
 * pedido (<tool_call>{…}</tool_call>) y, como respaldo, un objeto JSON suelto
 * o en bloque ```json con "name" de una herramienta conocida y "arguments"
 * (los modelos pequeños a veces olvidan las etiquetas).
 */
export function parseToolCalls(
  text: string,
  knownTools: string[]
): { calls: ToolCall[]; rest: string } {
  const calls: ToolCall[] = []
  const spans: [number, number][] = []

  const tag = /<tool_call>/gi
  let m: RegExpExecArray | null
  while ((m = tag.exec(text))) {
    const json = extractJson(text, m.index + m[0].length)
    const call = json && toCall(json, calls.length + 1)
    if (call) calls.push(call)
  }

  if (!calls.length && knownTools.length) {
    const names = knownTools.map((n) => n.replace(/\W/g, "")).join("|")
    const nameRe = new RegExp(`"name"\\s*:\\s*"(${names})"`, "g")
    while ((m = nameRe.exec(text))) {
      // Prueba con cada '{' anterior (del más cercano al más lejano).
      for (let o = text.lastIndexOf("{", m.index); o >= 0;) {
        const json = extractJson(text, o)
        if (json && o + json.length > m.index && /"arguments"/.test(json)) {
          const call = toCall(json, calls.length + 1)
          if (call) {
            calls.push(call)
            spans.push([o, o + json.length])
            nameRe.lastIndex = o + json.length
            break
          }
        }
        o = o > 0 ? text.lastIndexOf("{", o - 1) : -1
      }
    }
  }

  let rest = text
  for (const [a, b] of spans.reverse()) rest = rest.slice(0, a) + rest.slice(b)
  rest = rest
    .replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/gi, "")
    .replace(/```(json)?\s*```/g, "")
    .trim()
  return { calls, rest }
}

export function toolResultMessage(name: string, result: string): string {
  return `<tool_result name="${name}">\n${result}\n</tool_result>`
}
