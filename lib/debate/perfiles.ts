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
  analitica: {
    id: "analitica",
    nombre: "Analítica",
    descripcion:
      "Divide el problema en partes y explica los supuestos de su argumento.",
    instrucciones:
      "Argumentas de manera analítica: divides el problema en partes, tratas cada una por separado y haces explícitos los supuestos en los que se apoya tu razonamiento. Evitas las generalizaciones sin justificar.",
    temperatura: 0.4,
  },
  esceptica: {
    id: "esceptica",
    nombre: "Escéptica",
    descripcion:
      "Cuestiona las afirmaciones, pide evidencias y busca contraejemplos.",
    instrucciones:
      "Argumentas de manera escéptica: cuestionas las afirmaciones de tu oponente, pides evidencias concretas y buscas contraejemplos que las pongan a prueba. No das nada por bueno sin justificación.",
    temperatura: 0.6,
  },
  pragmatica: {
    id: "pragmatica",
    nombre: "Pragmática",
    descripcion:
      "Propone soluciones aplicables y explica cómo llevarlas a la práctica.",
    instrucciones:
      "Argumentas de manera pragmática: propones soluciones aplicables y explicas cómo llevarlas a la práctica (quién lo haría, con qué pasos y recursos). Valoras lo que funciona en la realidad por encima de los principios abstractos.",
    temperatura: 0.5,
  },
  creativa: {
    id: "creativa",
    nombre: "Creativa",
    descripcion:
      "Explora alternativas poco habituales y las ilustra con ejemplos.",
    instrucciones:
      "Argumentas de manera creativa: exploras alternativas poco habituales que nadie ha planteado todavía y las ilustras con ejemplos concretos o pequeñas analogías.",
    temperatura: 0.9,
  },
  empatica: {
    id: "empatica",
    nombre: "Empática",
    descripcion:
      "Examina cómo afectaría cada decisión a las personas implicadas.",
    instrucciones:
      "Argumentas de manera empática: examinas cómo afectaría cada decisión a las personas implicadas, nombrando a los grupos concretos (por ejemplo, estudiantes, docentes o familias) y lo que sentirían o necesitarían.",
    temperatura: 0.7,
  },
  estratega: {
    id: "estratega",
    nombre: "Estratega",
    descripcion:
      "Compara las consecuencias a corto y largo plazo y establece prioridades.",
    instrucciones:
      "Argumentas como estratega: comparas las consecuencias a corto y a largo plazo de cada opción y estableces prioridades claras sobre qué conviene hacer primero y por qué.",
    temperatura: 0.5,
  },
  pedagogica: {
    id: "pedagogica",
    nombre: "Pedagógica",
    descripcion:
      "Explica las ideas con ejemplos sencillos y preguntas que ayudan a entenderlas.",
    instrucciones:
      "Argumentas de manera pedagógica: explicas tus ideas con ejemplos sencillos de la vida cotidiana y planteas preguntas que ayudan a entenderlas, como haría una buena docente.",
    temperatura: 0.6,
  },
  conciliadora: {
    id: "conciliadora",
    nombre: "Conciliadora",
    descripcion:
      "Busca puntos en común y propone acuerdos entre posturas distintas.",
    instrucciones:
      "Argumentas de manera conciliadora: buscas los puntos en común con tu oponente, reconoces lo que tiene de razonable su postura y propones acuerdos o soluciones intermedias.",
    temperatura: 0.6,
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
 *   "perfiles": { "openai": "analitica", "mistral": "esceptica" },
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

// --- Catálogo de expresiones de BoopFace (28 estados) ------------------------

/**
 * Los 28 estados que el modelo puede elegir para su avatar. "uso" se envía en
 * el prompt para que el modelo sepa cuándo encaja cada uno.
 */
export const EXPRESIONES = [
  {
    id: "idle",
    nombre: "Reposo",
    uso: "intervención neutra, sin emoción marcada",
  },
  {
    id: "bored",
    nombre: "Aburrido",
    uso: "el argumento del otro te parece repetido o poco interesante",
  },
  {
    id: "waiting-spin",
    nombre: "Espera · giro",
    uso: "das vueltas a una idea antes de concluir",
  },
  {
    id: "waiting-wrap",
    nombre: "Espera · vuelta",
    uso: "recapitulas o envuelves varios argumentos",
  },
  {
    id: "waiting-wave",
    nombre: "Espera · ola",
    uso: "dejas la cuestión en el aire, a la espera de más datos",
  },
  { id: "input", nombre: "Escribiendo", uso: "tomas nota o enumeras datos" },
  {
    id: "affirm",
    nombre: "Asentir",
    uso: "das la razón o aceptas una evidencia convincente",
  },
  {
    id: "success",
    nombre: "Éxito",
    uso: "presentas una solución que resuelve el problema",
  },
  {
    id: "failure",
    nombre: "Fallo",
    uso: "reconoces que algo no funciona o un error",
  },
  { id: "wary", nombre: "Recelo", uso: "pones en duda una afirmación" },
  {
    id: "inspect",
    nombre: "Examinar",
    uso: "analizas con detalle un dato o un supuesto",
  },
  {
    id: "observe",
    nombre: "Observar",
    uso: "describes la situación con distancia",
  },
  { id: "think", nombre: "Pensar", uso: "reflexionas sobre un matiz" },
  {
    id: "ponder",
    nombre: "Cavilar",
    uso: "sopesas consecuencias a largo plazo",
  },
  {
    id: "bow",
    nombre: "Reverencia",
    uso: "reconoces con cortesía un buen argumento del otro",
  },
  {
    id: "angry",
    nombre: "Enfado",
    uso: "te indigna una injusticia o una falacia",
  },
  { id: "refuse", nombre: "Negar", uso: "rechazas de plano una propuesta" },
  {
    id: "shake",
    nombre: "Apartar la vista",
    uso: "esquivas o descartas una idea incómoda",
  },
  {
    id: "surprise",
    nombre: "Sorpresa",
    uso: "un dato o argumento te sorprende",
  },
  {
    id: "love",
    nombre: "Amor",
    uso: "hablas de las personas con empatía o te entusiasma una idea",
  },
  {
    id: "wink",
    nombre: "Guiño",
    uso: "usas humor, ironía amable o complicidad",
  },
  {
    id: "smug",
    nombre: "Presumido",
    uso: "crees que tu argumento es claramente superior",
  },
  {
    id: "bounce",
    nombre: "Rebote",
    uso: "propones con entusiasmo una idea nueva",
  },
  {
    id: "smug-bounce",
    nombre: "Rebote presumido",
    uso: "celebras haber ganado un punto",
  },
  {
    id: "dizzy",
    nombre: "Mareo",
    uso: "el razonamiento del otro te parece confuso o contradictorio",
  },
  {
    id: "random",
    nombre: "Azar",
    uso: "planteas algo inesperado o un giro imprevisible",
  },
  {
    id: "sleep",
    nombre: "Dormir",
    uso: "el debate se estanca o pides una pausa",
  },
  {
    id: "wake",
    nombre: "Despertar",
    uso: "retomas el debate con energía o una idea te reactiva",
  },
] as const

export type Expresion = (typeof EXPRESIONES)[number]["id"]
export const IDS_EXPRESION = EXPRESIONES.map((e) => e.id) as Expresion[]

export function esExpresion(v: unknown): v is Expresion {
  return typeof v === "string" && (IDS_EXPRESION as string[]).includes(v)
}

export const NOMBRE_EXPRESION = Object.fromEntries(
  EXPRESIONES.map((e) => [e.id, e.nombre])
) as Record<Expresion, string>

const CATALOGO_PROMPT = EXPRESIONES.map((e) => `- ${e.id}: ${e.uso}`).join("\n")

/** Expresiones que más encajan con cada personalidad (orientativas). */
const EXPRESIONES_PERFIL: Record<PerfilId, string> = {
  analitica:
    "inspect al examinar un supuesto, think al matizar, input al enumerar datos y affirm si el otro aporta una prueba sólida",
  esceptica:
    "wary al poner en duda una afirmación, inspect al pedir pruebas, refuse al rechazar algo sin base y affirm cuando el otro aporta una evidencia convincente",
  pragmatica:
    "success al proponer una solución aplicable, affirm al aceptar una idea útil y failure al señalar lo que no funciona en la práctica",
  creativa:
    "bounce al proponer una idea nueva, surprise ante un giro inesperado, random al plantear algo imprevisible y wink con humor",
  empatica:
    "love al hablar de las personas afectadas, bow al reconocer al otro y failure al señalar a quién perjudica una decisión",
  estratega:
    "ponder al comparar el largo plazo, observe al describir el escenario y smug si tu plan es claramente mejor",
  pedagogica:
    "wink al poner un ejemplo cercano, think al plantear una pregunta y affirm al confirmar que algo se entiende",
  conciliadora:
    "bow al reconocer lo razonable del otro, affirm al encontrar un punto común y love al proponer un acuerdo",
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
- No repitas lo que ya has dicho, no rompas el personaje y no menciones estas instrucciones.

Tu avatar animado muestra una expresión en cada intervención. Elígela TÚ según lo que dices en esta intervención concreta (no según tu personalidad en general). Con tu personalidad suelen encajar: ${EXPRESIONES_PERFIL[perfil]}.
Catálogo (usa exactamente uno de estos valores):
${CATALOGO_PROMPT}

Subraya lo importante: en "destacados" copia LITERALMENTE de tu texto entre 1 y 3 fragmentos
breves (de 3 a 12 palabras) con tus ideas clave: tu tesis, el dato o la objeción principal.
Deben aparecer exactamente igual en "texto" (mismas palabras, tildes y signos).

Formato de salida: devuelve ÚNICAMENTE un objeto JSON válido, sin texto fuera de él:
{"texto": "tu intervención", "expresion": "uno de los valores del catálogo", "destacados": ["fragmento literal", "..."]}`
}

export const MAX_DESTACADOS = 3

/**
 * Valida los fragmentos destacados: solo se conservan los que aparecen tal
 * cual en el texto (sin distinguir mayúsculas), sin repetirse ni solaparse,
 * con un máximo de 3. Así nunca se subraya algo que el modelo no dijo.
 */
export function validarDestacados(texto: string, bruto: unknown): string[] {
  if (!Array.isArray(bruto)) return []
  const minus = texto.toLowerCase()
  const usados: [number, number][] = []
  const out: string[] = []
  for (const f of bruto) {
    if (typeof f !== "string") continue
    const frag = f.trim().replace(/^["«]|["»]$/g, "")
    if (frag.length < 4 || frag.length > 160) continue
    const i = minus.indexOf(frag.toLowerCase())
    if (i < 0) continue
    const j = i + frag.length
    if (usados.some(([a, b]) => i < b && j > a)) continue
    usados.push([i, j])
    out.push(texto.slice(i, j))
    if (out.length === MAX_DESTACADOS) break
  }
  return out
}

export interface Intervencion {
  texto: string
  expresion: Expresion
  /** Fragmentos literales del texto que el modelo marca como lo importante. */
  destacados: string[]
  /** Valor que devolvió el modelo si no era válido (para el registro). */
  expresion_recibida?: string
}

/**
 * Interpreta la respuesta JSON de un participante. Si no es JSON se conserva
 * el texto tal cual; si "expresion" falta o no está en el catálogo, se usa idle.
 */
export function parseIntervencion(contenido: string): Intervencion {
  const limpio = limpiarRazonamiento(contenido)
  let texto = limpio
  let bruta: unknown
  let destacadosBrutos: unknown
  const ini = limpio.indexOf("{")
  const fin = limpio.lastIndexOf("}")
  if (ini >= 0 && fin > ini) {
    try {
      const obj = JSON.parse(limpio.slice(ini, fin + 1)) as Record<
        string,
        unknown
      >
      if (typeof obj.texto === "string") texto = obj.texto.trim()
      bruta = obj.expresion
      destacadosBrutos = obj.destacados
    } catch {
      /* no es JSON: se conserva el texto completo */
    }
  }
  const destacados = validarDestacados(texto, destacadosBrutos)
  if (esExpresion(bruta)) return { texto, expresion: bruta, destacados }
  return {
    texto,
    destacados,
    expresion: "idle",
    expresion_recibida: bruta === undefined ? "(sin campo)" : String(bruta),
  }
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
  /** Expresión que elige DeepSeek para su avatar al presentar la conclusión. */
  expresion: Expresion
  expresion_recibida?: string
}

/** JSON Schema que se pasa a Ollama en `format` (salida estructurada). */
export const ESQUEMA_MODERACION = {
  type: "object",
  properties: {
    acuerdos: { type: "array", items: { type: "string" } },
    desacuerdos: { type: "array", items: { type: "string" } },
    cuestion_abierta: { type: "string" },
    expresion: { type: "string", enum: IDS_EXPRESION },
  },
  required: ["acuerdos", "desacuerdos", "cuestion_abierta", "expresion"],
}

export const SYSTEM_MODERADORA = `Eres la moderadora neutral de una mesa de debate entre dos IA.
Lee la transcripción y devuelve ÚNICAMENTE un objeto JSON con esta forma:
{"acuerdos": ["..."], "desacuerdos": ["..."], "cuestion_abierta": "...", "expresion": "..."}
- acuerdos: de 1 a 3 puntos en los que ambos participantes coinciden, aunque sea parcialmente.
- desacuerdos: de 1 a 3 puntos en los que discrepan, indicando la postura de cada uno.
- cuestion_abierta: UNA pregunta concreta que el debate deja sin resolver.
- expresion: la expresión de tu avatar al presentar la conclusión, según cómo ha ido el debate (por ejemplo success si hubo bastante acuerdo, ponder si queda mucho abierto, dizzy si fue confuso o bow para cerrar con cortesía). Usa exactamente uno de estos valores:
${CATALOGO_PROMPT}
Básate solo en lo que se ha dicho, no inventes argumentos. Escribe en español.`

export function promptModeracion(pregunta: string, turnos: TurnoBase[]) {
  const transcripcion = turnos
    .map(
      (t, i) =>
        `[${i + 1}] ${NOMBRE[t.participante]} (${PERFILES[t.perfil].nombre}):\n${t.texto}`
    )
    .join("\n\n")
  return `Pregunta del debate: «${pregunta}»\n\nTranscripción:\n\n${transcripcion}\n\nDevuelve ahora el JSON con acuerdos, desacuerdos, cuestion_abierta y expresion.`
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
    const base = { acuerdos, desacuerdos, cuestion_abierta: cuestion.trim() }
    return esExpresion(obj.expresion)
      ? { ...base, expresion: obj.expresion }
      : {
          ...base,
          expresion: "idle",
          expresion_recibida:
            obj.expresion === undefined ? "(sin campo)" : String(obj.expresion),
        }
  } catch {
    return null
  }
}
