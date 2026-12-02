// Streaming desde el NAVEGADOR (modo pensado para Vercel).
//
// - "ollama": el navegador llama directamente a Ollama en el ordenador del
//   usuario (http://localhost:11434/api/chat). En Vercel, el servidor no puede
//   hacerlo: su "localhost" es la máquina de Vercel, no la tuya.
// - "openai" / "mistral": siguen pasando por /api/openai y /api/mistral,
//   porque las API keys NO pueden llegar al navegador.
//
// Este módulo no importa nada de servidor ni lee claves: solo variables
// NEXT_PUBLIC_*, que Next.js incrusta en el JavaScript del cliente.

import { readLines } from "@/lib/ai/stream"

import {
  type ChatMsg,
  esExpresion,
  type Expresion,
  type PerfilId,
  validarDestacados,
} from "./perfiles"

export const OLLAMA_URL = (
  process.env.NEXT_PUBLIC_OLLAMA_URL || "http://localhost:11434"
).replace(/\/$/, "")
export const OLLAMA_MODEL =
  process.env.NEXT_PUBLIC_OLLAMA_MODEL || "deepseek-r1:8b"

export type ProveedorStream = "openai" | "mistral" | "ollama"

export interface OpcionesStream {
  /** Perfil del participante (openai/mistral): el servidor pone el system prompt. */
  perfil?: PerfilId
  /** System prompt de la persona (solo ollama: se envía tal cual). */
  system?: string
  /** JSON Schema para salida estructurada (solo ollama). */
  format?: unknown
}

/** Error con la parte que ha fallado, para mostrarlo en la interfaz. */
export class ErrorStream extends Error {
  constructor(
    public proveedor: ProveedorStream,
    mensaje: string
  ) {
    super(mensaje)
  }
}

export async function* streamReply(
  provider: ProveedorStream,
  messages: ChatMsg[],
  signal?: AbortSignal,
  opciones: OpcionesStream = {}
): AsyncGenerator<string> {
  if (provider === "ollama") {
    yield* streamOllama(messages, signal, opciones)
  } else {
    yield* streamServidor(provider, messages, signal, opciones)
  }
}

const ayudaOllama = () => `Revisa:
1) Que Ollama está abierto en este ordenador ("ollama serve" o la app de Ollama).
2) Que OLLAMA_ORIGINS permite este origen (${typeof window !== "undefined" ? window.location.origin : "tu dominio"}) y que reiniciaste Ollama después de cambiarlo.
3) Que Chrome/Edge tiene permiso de «Acceso a la red local» para esta web: pulsa el icono de ajustes a la izquierda de la dirección → «Acceso a la red local» → Permitir, y vuelve a intentarlo. Safari y Brave no lo permiten.`

async function* streamOllama(
  messages: ChatMsg[],
  signal: AbortSignal | undefined,
  { system, format }: OpcionesStream
): AsyncGenerator<string> {
  let res: Response
  try {
    res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: true,
        think: false,
        format,
        messages: [
          ...(system ? [{ role: "system", content: system }] : []),
          ...messages,
        ],
        options: { temperature: 0.2, num_ctx: 8192 },
      }),
    })
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e
    // fetch lanza TypeError tanto si Ollama está apagado como si CORS lo
    // bloquea: el navegador no deja distinguir un caso del otro.
    throw new ErrorStream(
      "ollama",
      `No se pudo conectar con Ollama en ${OLLAMA_URL}.\n${ayudaOllama()}`
    )
  }

  if (!res.ok || !res.body) {
    const detalle = await res.text().catch(() => "")
    const msg =
      res.status === 404
        ? `Ollama no tiene el modelo ${OLLAMA_MODEL}. Ejecuta: ollama pull ${OLLAMA_MODEL}`
        : res.status === 403
          ? `Ollama rechazó el origen de esta web (HTTP 403). Añádelo a OLLAMA_ORIGINS y reinicia Ollama.`
          : `Ollama devolvió HTTP ${res.status}: ${detalle.slice(0, 200)}`
    throw new ErrorStream("ollama", msg)
  }

  // Respuesta NDJSON: un objeto JSON por línea.
  for await (const linea of readLines(res.body)) {
    const chunk = JSON.parse(linea) as {
      message?: { content?: string }
      error?: string
    }
    if (chunk.error) throw new ErrorStream("ollama", `Ollama: ${chunk.error}`)
    if (chunk.message?.content) yield chunk.message.content
  }
}

/** Turno de OpenAI o Mistral tal como lo devuelve /api/openai o /api/mistral. */
export interface TurnoRemoto {
  modelo: "openai" | "mistral"
  personalidad: PerfilId
  texto: string
  expresion: Expresion
  destacados: string[]
  modelo_api: string
}

/**
 * Pide UNA intervención a /api/openai o /api/mistral. El modelo genera el texto
 * y la expresión; el servidor valida la expresión y añade modelo y personalidad.
 */
export async function pedirTurno(
  provider: "openai" | "mistral",
  messages: ChatMsg[],
  perfil: PerfilId,
  signal?: AbortSignal
): Promise<TurnoRemoto> {
  const res = await fetch(`/api/${provider}`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ perfil, messages }),
  })
  const data = (await res.json().catch(() => ({}))) as Partial<TurnoRemoto> & {
    error?: { mensaje?: string; detalles?: string[] }
  }
  if (!res.ok || typeof data.texto !== "string") {
    throw new ErrorStream(
      provider,
      [
        data.error?.mensaje ?? `HTTP ${res.status}`,
        ...(data.error?.detalles ?? []),
      ].join(" ")
    )
  }
  // Doble red de seguridad: si llegara algo fuera del catálogo, idle.
  return {
    ...(data as TurnoRemoto),
    expresion: esExpresion(data.expresion) ? data.expresion : "idle",
    destacados: validarDestacados(data.texto, data.destacados),
  }
}

/** Compatibilidad con streamReply(): devuelve el texto del turno de una vez. */
async function* streamServidor(
  provider: "openai" | "mistral",
  messages: ChatMsg[],
  signal: AbortSignal | undefined,
  { perfil }: OpcionesStream
): AsyncGenerator<string> {
  const t = await pedirTurno(provider, messages, perfil ?? "analitica", signal)
  yield t.texto
}
