import "server-only"

// Integración con los tres modelos. Este módulo SOLO se ejecuta en el
// servidor ("server-only" hace fallar el build si un componente cliente lo
// importa): aquí se leen OPENAI_API_KEY y MISTRAL_API_KEY del entorno.

import { readLines } from "@/lib/ai/stream"

import {
  ESQUEMA_MODERACION,
  type ChatMsg,
  type ConfigDebate,
  limpiarRazonamiento,
  mensajesParaTurno,
  type Moderacion,
  NOMBRE,
  ordenTurnos,
  parseModeracion,
  type Participante,
  PERFILES,
  type PerfilId,
  promptModeracion,
  SYSTEM_MODERADORA,
  systemParticipante,
  type TurnoBase,
} from "./perfiles"

// --- Errores controlados ----------------------------------------------------

export type Parte = Participante | "ollama"
export type Fase = "validacion" | "debate" | "moderacion"
export type TipoFallo =
  | "configuracion"
  | "no_disponible"
  | "timeout"
  | "autenticacion"
  | "limite"
  | "http"
  | "modelo_no_encontrado"
  | "respuesta_vacia"
  | "respuesta_invalida"
  | "cancelado"

const STATUS: Record<TipoFallo, number> = {
  configuracion: 500,
  no_disponible: 503,
  timeout: 504,
  autenticacion: 502,
  limite: 502,
  http: 502,
  modelo_no_encontrado: 503,
  respuesta_vacia: 502,
  respuesta_invalida: 502,
  cancelado: 499,
}

/** Fallo de un proveedor: indica qué parte ha fallado y por qué. */
export class FalloIntegracion extends Error {
  fase: Fase = "debate"
  turnos: Turno[] = []
  constructor(
    public parte: Parte,
    public tipo: TipoFallo,
    mensaje: string,
    public statusProveedor?: number
  ) {
    super(ocultarSecretos(mensaje))
  }
  get status() {
    return STATUS[this.tipo]
  }
  toJSON() {
    return {
      fase: this.fase,
      parte: this.parte,
      proveedor: NOMBRE[this.parte],
      tipo: this.tipo,
      mensaje: this.message,
      ...(this.statusProveedor
        ? { status_proveedor: this.statusProveedor }
        : {}),
    }
  }
}

// --- Registro sin credenciales ---------------------------------------------

/** Elimina cualquier clave de API de un texto (mensajes de error, logs…). */
export function ocultarSecretos(texto: string) {
  let out = texto
  for (const k of [process.env.OPENAI_API_KEY, process.env.MISTRAL_API_KEY]) {
    if (k && k.length > 8) out = out.split(k).join("***")
  }
  return out.replace(/\b(sk-[\w*-]{6,}|mstrl_[\w*-]+)/g, "***")
}

export function log(id: string, mensaje: string) {
  console.info(`[debate ${id}] ${ocultarSecretos(mensaje)}`)
}

// --- Utilidades de red -------------------------------------------------------

const ms = (env: string | undefined, def: number) => Number(env) || def
const timeoutProveedor = () => ms(process.env.PROVIDER_TIMEOUT_MS, 60_000)
const timeoutOllama = () => ms(process.env.OLLAMA_TIMEOUT_MS, 240_000)

/** Señal que se cancela por timeout o si el cliente corta la petición. */
function senal(timeout: number, externa?: AbortSignal) {
  const t = AbortSignal.timeout(timeout)
  return { t, signal: externa ? AbortSignal.any([t, externa]) : t }
}

/** Convierte una excepción de red en un FalloIntegracion con su causa. */
function clasificar(
  parte: Parte,
  e: unknown,
  t: AbortSignal,
  timeout: number,
  externa?: AbortSignal
): FalloIntegracion {
  if (e instanceof FalloIntegracion) return e
  if (externa?.aborted) {
    return new FalloIntegracion(
      parte,
      "cancelado",
      "El cliente canceló la petición."
    )
  }
  if (t.aborted) {
    return new FalloIntegracion(
      parte,
      "timeout",
      `${NOMBRE[parte]} no respondió en ${timeout / 1000} s.`
    )
  }
  const causa = (e as { cause?: { code?: string } })?.cause?.code
  return new FalloIntegracion(
    parte,
    "no_disponible",
    `No se pudo conectar con ${NOMBRE[parte]}${causa ? ` (${causa})` : ""}: ${(e as Error)?.message ?? e}`
  )
}

async function falloHttp(parte: Parte, res: Response) {
  let detalle = ""
  try {
    const txt = await res.text()
    try {
      const j = JSON.parse(txt) as {
        error?: { message?: string } | string
        message?: string
      }
      detalle =
        (typeof j.error === "string" ? j.error : j.error?.message) ??
        j.message ??
        txt
    } catch {
      detalle = txt
    }
  } catch {}
  const tipo: TipoFallo =
    res.status === 401 || res.status === 403
      ? "autenticacion"
      : res.status === 429
        ? "limite"
        : res.status === 404 && parte === "ollama"
          ? "modelo_no_encontrado"
          : "http"
  return new FalloIntegracion(
    parte,
    tipo,
    `${NOMBRE[parte]} devolvió HTTP ${res.status}${detalle ? `: ${detalle.slice(0, 300)}` : ""}`,
    res.status
  )
}

// --- OpenAI y Mistral (API de chat compatible) -------------------------------

const PROVEEDORES = {
  openai: {
    url: () =>
      (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(
        /\/$/,
        ""
      ),
    clave: () => process.env.OPENAI_API_KEY || "",
    variable: "OPENAI_API_KEY",
    modelo: () => process.env.OPENAI_MODEL || "gpt-4.1-mini",
  },
  mistral: {
    url: () =>
      (process.env.MISTRAL_BASE_URL || "https://api.mistral.ai/v1").replace(
        /\/$/,
        ""
      ),
    clave: () => process.env.MISTRAL_API_KEY || "",
    variable: "MISTRAL_API_KEY",
    modelo: () => process.env.MISTRAL_MODEL || "mistral-small-latest",
  },
} satisfies Record<Participante, unknown>

export const modelos = () => ({
  openai: PROVEEDORES.openai.modelo(),
  mistral: PROVEEDORES.mistral.modelo(),
  ollama: ollamaModelo(),
})

export function comprobarClaves() {
  for (const p of ["openai", "mistral"] as const) {
    if (!PROVEEDORES[p].clave()) {
      throw new FalloIntegracion(
        p,
        "configuracion",
        `Falta ${PROVEEDORES[p].variable} en el entorno del servidor (.env.local o variables de Vercel).`
      )
    }
  }
}

export const clavesConfiguradas = () => ({
  openai: !!PROVEEDORES.openai.clave(),
  mistral: !!PROVEEDORES.mistral.clave(),
})

const MAX_TOKENS_TURNO = 400

/** Hace la petición /chat/completions y devuelve la Response si es 2xx. */
async function peticionChat(
  parte: Participante,
  mensajes: ChatMsg[],
  perfil: PerfilId,
  stream: boolean,
  signal: AbortSignal
) {
  const prov = PROVEEDORES[parte]
  if (!prov.clave()) {
    throw new FalloIntegracion(
      parte,
      "configuracion",
      `Falta ${prov.variable} en el entorno del servidor.`
    )
  }
  const modelo = prov.modelo()
  // Los modelos de razonamiento de OpenAI (gpt-5*, o*) no aceptan temperature.
  const razonador = parte === "openai" && /^(gpt-5|o\d)/.test(modelo)
  const res = await fetch(`${prov.url()}/chat/completions`, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${prov.clave()}`,
    },
    body: JSON.stringify({
      model: modelo,
      stream,
      messages: [
        { role: "system", content: systemParticipante(parte, perfil) },
        ...mensajes,
      ],
      ...(razonador ? {} : { temperature: PERFILES[perfil].temperatura }),
      ...(parte === "openai"
        ? { max_completion_tokens: razonador ? 4000 : MAX_TOKENS_TURNO }
        : { max_tokens: MAX_TOKENS_TURNO }),
    }),
  })
  if (!res.ok) throw await falloHttp(parte, res)
  return { res, modelo }
}

/** Mistral puede devolver `content` como texto o como lista de trozos. */
function textoDe(content: unknown): string {
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content
      .map((c) =>
        typeof c === "string" ? c : ((c as { text?: string })?.text ?? "")
      )
      .join("")
  }
  return ""
}

/** Una intervención completa (sin streaming). */
export async function generarTurno(
  parte: Participante,
  mensajes: ChatMsg[],
  perfil: PerfilId,
  externa?: AbortSignal
) {
  const timeout = timeoutProveedor()
  const { t, signal } = senal(timeout, externa)
  try {
    const { res, modelo } = await peticionChat(
      parte,
      mensajes,
      perfil,
      false,
      signal
    )
    const data = (await res.json()) as {
      choices?: { message?: { content?: unknown } }[]
    }
    const texto = textoDe(data.choices?.[0]?.message?.content).trim()
    if (!texto) {
      throw new FalloIntegracion(
        parte,
        "respuesta_vacia",
        `${NOMBRE[parte]} devolvió una respuesta sin texto.`
      )
    }
    return { texto, modelo }
  } catch (e) {
    throw clasificar(parte, e, t, timeout, externa)
  }
}

/**
 * Una intervención en streaming (texto plano). La usa el modo "navegador":
 * el cliente llama a /api/openai o /api/mistral y la clave sigue en el servidor.
 */
export async function streamTurno(
  parte: Participante,
  mensajes: ChatMsg[],
  perfil: PerfilId,
  externa?: AbortSignal
): Promise<ReadableStream<Uint8Array>> {
  const timeout = timeoutProveedor()
  const { t, signal } = senal(timeout, externa)
  let res: Response
  try {
    res = (await peticionChat(parte, mensajes, perfil, true, signal)).res
  } catch (e) {
    throw clasificar(parte, e, t, timeout, externa)
  }
  const body = res.body!
  const enc = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const linea of readLines(body)) {
          if (!linea.startsWith("data:")) continue
          const data = linea.slice(5).trim()
          if (data === "[DONE]") break
          const chunk = JSON.parse(data) as {
            choices?: { delta?: { content?: unknown } }[]
          }
          const delta = textoDe(chunk.choices?.[0]?.delta?.content)
          if (delta) controller.enqueue(enc.encode(delta))
        }
        controller.close()
      } catch (e) {
        controller.error(clasificar(parte, e, t, timeout, externa))
      }
    },
  })
}

// --- DeepSeek en local mediante Ollama ---------------------------------------

const ollamaUrl = () =>
  (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "")
const ollamaModelo = () => process.env.OLLAMA_MODEL || "deepseek-r1:8b"

/**
 * Comprueba que Ollama responde y tiene el modelo. Se hace ANTES del debate
 * para no gastar llamadas a OpenAI/Mistral si la moderadora no va a poder actuar.
 */
export async function comprobarOllama(externa?: AbortSignal) {
  const timeout = 3000
  const { t, signal } = senal(timeout, externa)
  try {
    const res = await fetch(`${ollamaUrl()}/api/tags`, {
      signal,
      cache: "no-store",
    })
    if (!res.ok) throw await falloHttp("ollama", res)
    const { models = [] } = (await res.json()) as {
      models?: { name: string }[]
    }
    const modelo = ollamaModelo()
    const nombres = models.map((m) => m.name)
    if (!nombres.includes(modelo) && !nombres.includes(`${modelo}:latest`)) {
      throw new FalloIntegracion(
        "ollama",
        "modelo_no_encontrado",
        `Ollama está en marcha en ${ollamaUrl()} pero falta el modelo ${modelo}. Ejecuta: ollama pull ${modelo}`
      )
    }
  } catch (e) {
    const f = clasificar("ollama", e, t, timeout, externa)
    if (f.tipo === "no_disponible" || f.tipo === "timeout") {
      f.message = process.env.VERCEL
        ? `En Vercel el servidor no puede llegar a tu Ollama (${ollamaUrl()} es la máquina de Vercel). Usa el modo «Navegador → Ollama» con Ollama abierto en tu ordenador.`
        : `Ollama no está disponible en ${ollamaUrl()}. Arráncalo con "ollama serve" (o abre la app de Ollama).`
    }
    throw f
  }
}

async function llamarOllama(prompt: string, signal: AbortSignal) {
  const res = await fetch(`${ollamaUrl()}/api/chat`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: ollamaModelo(),
      stream: false,
      think: false,
      format: ESQUEMA_MODERACION,
      messages: [
        { role: "system", content: SYSTEM_MODERADORA },
        { role: "user", content: prompt },
      ],
      options: {
        temperature: 0.2,
        num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 8192,
        num_predict: 1500,
      },
    }),
  })
  if (!res.ok) throw await falloHttp("ollama", res)
  const data = (await res.json()) as {
    message?: { content?: string }
    error?: string
  }
  if (data.error)
    throw new FalloIntegracion("ollama", "http", `Ollama: ${data.error}`)
  return data.message?.content ?? ""
}

/** Envía el diálogo a DeepSeek (Ollama) y devuelve la síntesis. */
export async function moderar(
  pregunta: string,
  turnos: TurnoBase[],
  externa?: AbortSignal,
  id = "-"
): Promise<Moderacion> {
  const timeout = timeoutOllama()
  const { t, signal } = senal(timeout, externa)
  const prompt = promptModeracion(pregunta, turnos)
  try {
    // Un reintento si el modelo pequeño devuelve un JSON incompleto.
    for (let intento = 1; intento <= 2; intento++) {
      const texto = await llamarOllama(prompt, signal)
      const m = parseModeracion(texto)
      if (m) return m
      log(
        id,
        `  ollama devolvió JSON no válido (intento ${intento}): ${limpiarRazonamiento(texto).slice(0, 120)}`
      )
    }
    throw new FalloIntegracion(
      "ollama",
      "respuesta_invalida",
      "DeepSeek no devolvió una síntesis con acuerdos, desacuerdos y cuestión abierta."
    )
  } catch (e) {
    const f = clasificar("ollama", e, t, timeout, externa)
    if (f.tipo === "no_disponible") {
      f.message = `Ollama dejó de estar disponible en ${ollamaUrl()} durante la moderación.`
    }
    throw f
  }
}

// --- Orquestación del debate -------------------------------------------------

export interface Turno extends TurnoBase {
  orden: number
  ronda: number
  proveedor: string
  modelo: string
  perfil_nombre: string
  duracion_ms: number
}

export interface ResultadoDebate {
  id: string
  pregunta: string
  perfiles: Record<Participante, { id: PerfilId; nombre: string }>
  turnos: Turno[]
  moderacion: Moderacion & {
    participante: "moderadora"
    proveedor: string
    modelo: string
    duracion_ms: number
  }
  duracion_ms: number
}

/** Eventos que se envían en streaming (POST /api/debate con "stream": true). */
export type EventoDebate =
  { tipo: "turno"; turno: Turno } | { tipo: "moderando"; modelo: string }

export async function ejecutarDebate(
  cfg: ConfigDebate,
  id: string,
  externa?: AbortSignal,
  onEvento?: (e: EventoDebate) => void
): Promise<ResultadoDebate> {
  const inicio = Date.now()
  const turnos: Turno[] = []
  let fase: Fase = "debate"
  let parte: Parte = "openai"
  try {
    comprobarClaves()
    fase = "moderacion"
    parte = "ollama"
    log(id, `→ ollama   GET /api/tags (comprobación previa de la moderadora)`)
    await comprobarOllama(externa)
    log(id, `← ollama   OK, modelo ${ollamaModelo()} disponible`)
    fase = "debate"

    for (const { ronda, participante } of ordenTurnos(cfg.rondas, cfg.inicia)) {
      parte = participante
      const perfil = cfg.perfiles[participante]
      const mensajes = mensajesParaTurno(cfg.pregunta, turnos, participante)
      const t0 = Date.now()
      log(
        id,
        `→ ${participante.padEnd(8)} turno ${turnos.length + 1} (ronda ${ronda}, perfil ${perfil}, modelo ${modelos()[participante]})`
      )
      const r = await generarTurno(participante, mensajes, perfil, externa)
      const dur = Date.now() - t0
      log(
        id,
        `← ${participante.padEnd(8)} OK ${dur} ms, ${r.texto.length} caracteres`
      )
      const turno: Turno = {
        orden: turnos.length + 1,
        ronda,
        participante,
        proveedor: NOMBRE[participante],
        modelo: r.modelo,
        perfil,
        perfil_nombre: PERFILES[perfil].nombre,
        texto: r.texto,
        duracion_ms: dur,
      }
      turnos.push(turno)
      onEvento?.({ tipo: "turno", turno })
    }

    fase = "moderacion"
    parte = "ollama"
    onEvento?.({ tipo: "moderando", modelo: ollamaModelo() })
    const t0 = Date.now()
    log(
      id,
      `→ ollama   moderación con ${ollamaModelo()} (${turnos.length} intervenciones)`
    )
    const m = await moderar(cfg.pregunta, turnos, externa, id)
    const dur = Date.now() - t0
    log(
      id,
      `← ollama   OK ${dur} ms, ${m.acuerdos.length} acuerdos, ${m.desacuerdos.length} desacuerdos`
    )

    return {
      id,
      pregunta: cfg.pregunta,
      perfiles: {
        openai: {
          id: cfg.perfiles.openai,
          nombre: PERFILES[cfg.perfiles.openai].nombre,
        },
        mistral: {
          id: cfg.perfiles.mistral,
          nombre: PERFILES[cfg.perfiles.mistral].nombre,
        },
      },
      turnos,
      moderacion: {
        participante: "moderadora",
        proveedor: NOMBRE.ollama,
        modelo: ollamaModelo(),
        ...m,
        duracion_ms: dur,
      },
      duracion_ms: Date.now() - inicio,
    }
  } catch (e) {
    const f =
      e instanceof FalloIntegracion
        ? e
        : new FalloIntegracion(parte, "http", (e as Error).message)
    if (f.tipo === "configuracion") f.fase = "debate"
    else f.fase = fase
    f.turnos = turnos
    log(id, `✗ ${f.parte} falló [${f.tipo}] en fase ${f.fase}: ${f.message}`)
    throw f
  }
}

// --- Voz (texto a voz con OpenAI) --------------------------------------------

export type QuienVoz = Participante | "moderadora"

/** Voz de cada IA (gpt-4o-mini-tts). Se pueden cambiar en .env.local. */
const VOCES: Record<QuienVoz, () => string> = {
  openai: () => process.env.VOZ_OPENAI || "sage",
  mistral: () => process.env.VOZ_MISTRAL || "ash",
  moderadora: () => process.env.VOZ_MODERADORA || "coral",
}

/** Tono de voz según la personalidad. */
const TONO: Record<PerfilId, string> = {
  analitica: "sereno, ordenado y metódico, marcando cada parte del argumento",
  esceptica: "escéptico e incisivo, con un punto de ironía al cuestionar",
  pragmatica: "directo, resolutivo y práctico",
  creativa: "entusiasta, vivo y juguetón",
  empatica: "cálido, cercano y comprensivo",
  estratega: "pausado, reflexivo y seguro",
  pedagogica: "claro, amable y paciente, como una buena profesora",
  conciliadora: "suave, tranquilo y conciliador",
}

export const MAX_TEXTO_VOZ = 4000

/** Convierte un texto en audio MP3 con la API de OpenAI (la clave no sale del servidor). */
export async function sintetizarVoz(
  texto: string,
  quien: QuienVoz,
  perfil: PerfilId | undefined,
  externa?: AbortSignal
) {
  const clave = process.env.OPENAI_API_KEY
  if (!clave) {
    throw new FalloIntegracion(
      "openai",
      "configuracion",
      "Falta OPENAI_API_KEY en el entorno del servidor (necesaria para la voz)."
    )
  }
  const tono =
    quien === "moderadora"
      ? "neutral, sereno y claro, como una presentadora que resume un debate"
      : perfil
        ? TONO[perfil]
        : "natural"
  const timeout = timeoutProveedor()
  const { t, signal } = senal(timeout, externa)
  try {
    const res = await fetch(`${PROVEEDORES.openai.url()}/audio/speech`, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${clave}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts",
        voice: VOCES[quien](),
        input: texto,
        instructions: `Habla en español de España, con naturalidad. Tono ${tono}.`,
        response_format: "mp3",
      }),
    })
    if (!res.ok || !res.body) throw await falloHttp("openai", res)
    return res
  } catch (e) {
    throw clasificar("openai", e, t, timeout, externa)
  }
}
