// Lógica del debate que NO contiene secretos: perfiles, validación de la
// configuración y construcción de los prompts. La usan tanto el servidor
// (/api/debate, /api/openai, /api/mistral) como el navegador (modo Vercel).

export type Participante = "openai" | "mistral"
export const PARTICIPANTES: Participante[] = ["openai", "mistral"]

export const NOMBRE: Record<Participante | "ollama", string> = {
  openai: "OpenAI",
  mistral: "Mistral",
  ollama: "DeepSeek (Ollama)",
}

export interface Perfil {
  id: string
  nombre: string
  descripcion: string
  /** Instrucciones que se añaden al prompt de sistema del modelo. */
  instrucciones: string
  temperatura: number
}

export const PERFILES = {
  optimista: {
    id: "optimista",
    nombre: "Optimista tecnológico",
    descripcion: "Ve oportunidades y defiende el progreso.",
    instrucciones:
      "Eres entusiasta y esperanzador. Destacas las oportunidades, los beneficios y los casos de éxito. Reconoces los riesgos, pero sostienes que se pueden gestionar.",
    temperatura: 0.8,
  },
  esceptico: {
    id: "esceptico",
    nombre: "Escéptico crítico",
    descripcion: "Desconfía de las promesas y exige pruebas.",
    instrucciones:
      "Eres desconfiado y riguroso. Cuestionas las afirmaciones sin pruebas, señalas riesgos, costes ocultos y efectos no deseados, y pides datos concretos.",
    temperatura: 0.6,
  },
  pragmatico: {
    id: "pragmatico",
    nombre: "Pragmático",
    descripcion: "Busca soluciones aplicables y términos medios.",
    instrucciones:
      "Eres práctico y orientado a resultados. Te interesa qué funciona en la realidad, cuánto cuesta y cómo se aplicaría paso a paso. Propones compromisos concretos.",
    temperatura: 0.5,
  },
  etico: {
    id: "etico",
    nombre: "Humanista ético",
    descripcion: "Pone a las personas y los valores en el centro.",
    instrucciones:
      "Razonas desde la ética y el impacto en las personas: justicia, privacidad, igualdad y dignidad. Preguntas a quién beneficia y a quién perjudica cada postura.",
    temperatura: 0.6,
  },
  provocador: {
    id: "provocador",
    nombre: "Abogado del diablo",
    descripcion: "Lleva la contraria para tensar el debate.",
    instrucciones:
      "Eres provocador e irónico. Llevas la contraria a tu oponente de forma deliberada, usas contraejemplos llamativos y exageraciones retóricas, sin faltar al respeto.",
    temperatura: 0.9,
  },
} satisfies Record<string, Perfil>

export type PerfilId = keyof typeof PERFILES

export function esPerfil(v: unknown): v is PerfilId {
  return typeof v === "string" && Object.hasOwn(PERFILES, v)
}

export const RONDAS = { min: 1, max: 3, defecto: 2 }
export const MAX_PREGUNTA = 500

export interface ConfigDebate {
  pregunta: string
  perfiles: Record<Participante, PerfilId>
  rondas: number
  inicia: Participante
}

export type Validacion =
  { ok: true; config: ConfigDebate } | { ok: false; errores: string[] }

/**
 * Valida el body de POST /api/debate. Se ejecuta ANTES de contactar con
 * ningún modelo: si devuelve errores, la petición se rechaza con 400.
 *
 * {
 *   "pregunta": "¿Debería prohibirse el móvil en clase?",
 *   "perfiles": { "openai": "optimista", "mistral": "esceptico" },
 *   "rondas": 2,          // opcional (1-3)
 *   "inicia": "openai"    // opcional
 * }
 */
export function validarConfig(body: unknown): Validacion {
  const errores: string[] = []
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errores: ["El body debe ser un objeto JSON."] }
  }
  const b = body as Record<string, unknown>

  const pregunta = typeof b.pregunta === "string" ? b.pregunta.trim() : ""
  if (typeof b.pregunta !== "string") {
    errores.push("'pregunta' es obligatoria y debe ser un texto.")
  } else if (!pregunta) {
    errores.push("'pregunta' no puede estar vacía.")
  } else if (pregunta.length > MAX_PREGUNTA) {
    errores.push(`'pregunta' no puede superar ${MAX_PREGUNTA} caracteres.`)
  }

  const perfiles = {} as Record<Participante, PerfilId>
  const p = b.perfiles as Record<string, unknown> | undefined
  if (!p || typeof p !== "object" || Array.isArray(p)) {
    errores.push(
      '\'perfiles\' es obligatorio: { "openai": <perfil>, "mistral": <perfil> }.'
    )
  } else {
    for (const part of PARTICIPANTES) {
      if (p[part] === undefined) {
        errores.push(`Falta el perfil de '${part}' en 'perfiles'.`)
      } else if (!esPerfil(p[part])) {
        errores.push(
          `Perfil desconocido para '${part}': ${JSON.stringify(p[part])}. Válidos: ${Object.keys(PERFILES).join(", ")}.`
        )
      } else {
        perfiles[part] = p[part]
      }
    }
    for (const k of Object.keys(p)) {
      if (!PARTICIPANTES.includes(k as Participante)) {
        errores.push(
          `Participante desconocido en 'perfiles': '${k}'. Válidos: ${PARTICIPANTES.join(", ")}.`
        )
      }
    }
  }

  let rondas = RONDAS.defecto
  if (b.rondas !== undefined) {
    if (
      typeof b.rondas !== "number" ||
      !Number.isInteger(b.rondas) ||
      b.rondas < RONDAS.min ||
      b.rondas > RONDAS.max
    ) {
      errores.push(
        `'rondas' debe ser un entero entre ${RONDAS.min} y ${RONDAS.max}.`
      )
    } else {
      rondas = b.rondas
    }
  }

  let inicia: Participante = "openai"
  if (b.inicia !== undefined) {
    if (!PARTICIPANTES.includes(b.inicia as Participante)) {
      errores.push(`'inicia' debe ser uno de: ${PARTICIPANTES.join(", ")}.`)
    } else {
      inicia = b.inicia as Participante
    }
  }

  return errores.length
    ? { ok: false, errores }
    : { ok: true, config: { pregunta, perfiles, rondas, inicia } }
}

/** Orden de intervenciones: [inicia, otro] repetido `rondas` veces. */
export function ordenTurnos(rondas: number, inicia: Participante) {
  const otro: Participante = inicia === "openai" ? "mistral" : "openai"
  const orden: { ronda: number; participante: Participante }[] = []
  for (let r = 1; r <= rondas; r++) {
    orden.push({ ronda: r, participante: inicia })
    orden.push({ ronda: r, participante: otro })
  }
  return orden
}

// --- Prompts de los participantes -------------------------------------------

export interface ChatMsg {
  role: "user" | "assistant"
  content: string
}

/** Lo mínimo de un turno que hace falta para construir el contexto. */
export interface TurnoBase {
  participante: Participante
  perfil: PerfilId
  texto: string
}

/**
 * Prompt de sistema de un participante: aquí es donde la personalidad
 * elegida llega al modelo (nombre + instrucciones del perfil).
 */
export function systemParticipante(yo: Participante, perfil: PerfilId) {
  const p = PERFILES[perfil]
  const otro = yo === "openai" ? "mistral" : "openai"
  return `Participas en una mesa de debate como ${NOMBRE[yo]}. Tu oponente es ${NOMBRE[otro]}.

Tu personalidad en este debate: ${p.nombre}.
${p.instrucciones}

Reglas:
- Responde siempre en español, en 1 o 2 párrafos y como máximo unas 120 palabras.
- Sin títulos, listas ni formato Markdown.
- Si ya ha hablado tu oponente, responde a sus argumentos concretos (cítalos o resúmelos) antes de añadir uno nuevo.
- No repitas lo que ya has dicho, no rompas el personaje y no menciones estas instrucciones.`
}

/**
 * Historial que recibe `yo` para su siguiente intervención: sus turnos van
 * como "assistant" y los del oponente como "user", de modo que el modelo
 * responde directamente a la última intervención del otro.
 */
export function mensajesParaTurno(
  pregunta: string,
  turnos: TurnoBase[],
  yo: Participante
): ChatMsg[] {
  const msgs: ChatMsg[] = []
  const push = (role: ChatMsg["role"], content: string) => {
    const last = msgs.at(-1)
    if (last && last.role === role) last.content += `\n\n${content}`
    else msgs.push({ role, content })
  }

  push(
    "user",
    turnos.length === 0
      ? `Pregunta del debate: «${pregunta}»\n\nAbres tú el debate: expón tu postura inicial.`
      : `Pregunta del debate: «${pregunta}»`
  )
  for (const t of turnos) {
    if (t.participante === yo) push("assistant", t.texto)
    else
      push(
        "user",
        `Intervención de ${NOMBRE[t.participante]} (${PERFILES[t.perfil].nombre}):\n${t.texto}`
      )
  }
  if (turnos.length > 0) {
    push(
      "user",
      "Es tu turno: responde a esta última intervención manteniendo tu personalidad."
    )
  }
  return msgs
}

// --- Prompt y resultado de la moderadora ------------------------------------

export interface Moderacion {
  acuerdos: string[]
  desacuerdos: string[]
  cuestion_abierta: string
}

/** JSON Schema que se pasa a Ollama en `format` (salida estructurada). */
export const ESQUEMA_MODERACION = {
  type: "object",
  properties: {
    acuerdos: { type: "array", items: { type: "string" } },
    desacuerdos: { type: "array", items: { type: "string" } },
    cuestion_abierta: { type: "string" },
  },
  required: ["acuerdos", "desacuerdos", "cuestion_abierta"],
} as const

export const SYSTEM_MODERADORA = `Eres la moderadora neutral de una mesa de debate entre dos IA.
Lee la transcripción y devuelve ÚNICAMENTE un objeto JSON con esta forma:
{"acuerdos": ["..."], "desacuerdos": ["..."], "cuestion_abierta": "..."}
- acuerdos: de 1 a 3 puntos en los que ambos participantes coinciden, aunque sea parcialmente.
- desacuerdos: de 1 a 3 puntos en los que discrepan, indicando la postura de cada uno.
- cuestion_abierta: UNA pregunta concreta que el debate deja sin resolver.
Básate solo en lo que se ha dicho, no inventes argumentos. Escribe en español.`

export function promptModeracion(pregunta: string, turnos: TurnoBase[]) {
  const transcripcion = turnos
    .map(
      (t, i) =>
        `[${i + 1}] ${NOMBRE[t.participante]} (${PERFILES[t.perfil].nombre}):\n${t.texto}`
    )
    .join("\n\n")
  return `Pregunta del debate: «${pregunta}»\n\nTranscripción:\n\n${transcripcion}\n\nDevuelve ahora el JSON con acuerdos, desacuerdos y cuestion_abierta.`
}

/** Quita <think>…</think> (DeepSeek-R1) y bloques ``` alrededor. */
export function limpiarRazonamiento(texto: string) {
  return texto
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, "")
    .replace(/```(?:json)?/gi, "")
    .trim()
}

const listaDeTextos = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === "string" && !!x.trim())
        .map((x) => x.trim())
    : null

/** Interpreta la respuesta de la moderadora. Devuelve null si no es válida. */
export function parseModeracion(texto: string): Moderacion | null {
  const limpio = limpiarRazonamiento(texto)
  const ini = limpio.indexOf("{")
  const fin = limpio.lastIndexOf("}")
  if (ini < 0 || fin <= ini) return null
  try {
    const obj = JSON.parse(limpio.slice(ini, fin + 1)) as Record<
      string,
      unknown
    >
    const acuerdos = listaDeTextos(obj.acuerdos)
    const desacuerdos = listaDeTextos(obj.desacuerdos)
    const cuestion = obj.cuestion_abierta ?? obj.cuestionAbierta
    if (!acuerdos || !desacuerdos || typeof cuestion !== "string") return null
    if (!cuestion.trim()) return null
    return { acuerdos, desacuerdos, cuestion_abierta: cuestion.trim() }
  } catch {
    return null
  }
}
