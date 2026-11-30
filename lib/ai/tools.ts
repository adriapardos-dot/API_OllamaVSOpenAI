import { agents } from "./agents"
import { evaluate } from "./math"
import type { AgentEvent, ProviderId, ToolDefinition } from "./types"

export interface ToolContext {
  provider: ProviderId
  model: string
  think: boolean
  maxTokens: number
  signal?: AbortSignal
  emit: (e: AgentEvent) => void
  /** Profundidad de delegación (evita bucles infinitos entre agentes). */
  depth: number
}

export interface Tool {
  definition: ToolDefinition
  execute(args: Record<string, unknown>, ctx: ToolContext): Promise<string>
}

export const MAX_DELEGATION_DEPTH = 2

export const tools: Record<string, Tool> = {
  calculadora: {
    definition: {
      name: "calculadora",
      description:
        "Evalúa una expresión matemática de forma exacta. Soporta + - * / % ^, paréntesis, pi, e, sqrt, abs, round, floor, ceil, sin, cos, tan, log, ln, exp, min, max, pow.",
      parameters: {
        type: "object",
        properties: {
          expresion: {
            type: "string",
            description: "Expresión a evaluar, p. ej. '(1234*5678)/3'",
          },
        },
        required: ["expresion"],
      },
    },
    async execute(args) {
      const expr = String(args.expresion ?? args.expression ?? args.input ?? "")
      try {
        return String(evaluate(expr))
      } catch (e) {
        return `Error: ${(e as Error).message}`
      }
    },
  },

  fecha_hora: {
    definition: {
      name: "fecha_hora",
      description: "Devuelve la fecha y hora actuales.",
      parameters: {
        type: "object",
        properties: {
          zona_horaria: {
            type: "string",
            description: "Zona horaria IANA, p. ej. 'Europe/Madrid' (opcional)",
          },
        },
      },
    },
    async execute(args) {
      const tz =
        typeof args.zona_horaria === "string" && args.zona_horaria
          ? args.zona_horaria
          : process.env.TZ_DEFAULT || "Europe/Madrid"
      try {
        const now = new Date().toLocaleString("es-ES", {
          timeZone: tz,
          dateStyle: "full",
          timeStyle: "long",
        })
        return `${now} (${tz})`
      } catch {
        return `Zona horaria no válida: ${tz}. UTC: ${new Date().toISOString()}`
      }
    },
  },

  consultar_agente: {
    definition: {
      name: "consultar_agente",
      description:
        "Delega una subtarea en otro agente especializado y devuelve su respuesta.",
      parameters: {
        type: "object",
        properties: {
          agente: {
            type: "string",
            enum: Object.keys(agents).filter((a) => a !== "orquestador"),
            description: "Agente al que delegar",
          },
          instruccion: {
            type: "string",
            description: "Instrucción completa y autocontenida para el agente",
          },
        },
        required: ["agente", "instruccion"],
      },
    },
    async execute(args, ctx) {
      const agentId = String(args.agente ?? "")
      const instruccion = String(args.instruccion ?? "")
      if (!agents[agentId] || agentId === "orquestador") {
        return `Error: agente desconocido '${agentId}'.`
      }
      if (ctx.depth >= MAX_DELEGATION_DEPTH) {
        return "Error: profundidad máxima de delegación alcanzada."
      }
      // Import dinámico para evitar dependencia circular tools <-> runner.
      const { runAgent } = await import("./runner")
      const sub = await runAgent({
        agentId,
        messages: [{ role: "user", content: instruccion }],
        provider: ctx.provider,
        model: ctx.model,
        think: ctx.think,
        maxTokens: ctx.maxTokens,
        signal: ctx.signal,
        emit: ctx.emit,
        depth: ctx.depth + 1,
      })
      return sub.reply
    },
  },
}
