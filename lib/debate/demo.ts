// Debate de ejemplo para el MODO DE PRUEBA: un turno por cada uno de los 28
// estados de BoopFace, repartidos entre OpenAI, Mistral y DeepSeek. No llama a
// ninguna API: la interfaz lo carga en el mismo estado que un debate real y lo
// recorre con la misma lógica de reproducción (avatar.play(turno.expresion)).

import type { Expresion, Moderacion, PerfilId } from "./perfiles"

export const PREGUNTA_DEMO =
  "¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?"

export const PERFILES_DEMO: Record<"openai" | "mistral", PerfilId> = {
  openai: "creativa",
  mistral: "esceptica",
}

type Quien = "openai" | "mistral" | "moderadora"

const GUION: [Quien, Expresion, string][] = [
  [
    "moderadora",
    "wake",
    "Buenos días. Abrimos la mesa: ¿prohibimos la IA en las pruebas prácticas de programación?",
  ],
  [
    "openai",
    "bounce",
    "¡Propongo lo contrario! Pruebas donde la IA esté permitida y se evalúe cómo la dirigimos.",
  ],
  [
    "mistral",
    "wary",
    "¿Y cómo sabremos qué parte del código entiende de verdad el estudiante?",
  ],
  [
    "openai",
    "think",
    "Buena pregunta. Podría pedirse que explique cada decisión en voz alta mientras programa.",
  ],
  [
    "mistral",
    "inspect",
    "Veamos ese supuesto: explicar en voz alta exige tiempo y un evaluador por alumno.",
  ],
  [
    "openai",
    "input",
    "Anoto los costes: grabación de pantalla, diez minutos de defensa y una rúbrica común.",
  ],
  [
    "mistral",
    "affirm",
    "Eso sí es concreto. Una defensa oral breve aporta evidencia de comprensión.",
  ],
  [
    "moderadora",
    "observe",
    "Observo un primer acercamiento: ambos valoran que el alumno justifique su código.",
  ],
  [
    "openai",
    "wink",
    "Además, si la IA se equivoca a propósito, sabremos quién la revisa y quién copia.",
  ],
  [
    "mistral",
    "surprise",
    "¿Errores sembrados a propósito? No lo esperaba; es una forma ingeniosa de evaluar.",
  ],
  [
    "openai",
    "success",
    "Ahí está la solución: la prueba mide revisar y corregir, no solo escribir.",
  ],
  [
    "mistral",
    "refuse",
    "No en todos los niveles. En primero hay que dominar lo básico sin ayuda.",
  ],
  [
    "openai",
    "failure",
    "Tienes razón, mi propuesta falla con quien aún no sabe leer código.",
  ],
  [
    "mistral",
    "smug",
    "Lo sabía: sin fundamentos, la IA solo maquilla las carencias.",
  ],
  [
    "openai",
    "shake",
    "Prefiero no entrar en quién tenía razón; centrémonos en el diseño de la prueba.",
  ],
  [
    "mistral",
    "angry",
    "¡Lo que me indigna es que se ponga nota a un código que nadie entiende!",
  ],
  [
    "moderadora",
    "bow",
    "Agradezco la pasión de ambos. Pido calma y argumentos.",
  ],
  [
    "openai",
    "love",
    "Pensemos en quien llega con miedo a programar: la IA puede darle confianza.",
  ],
  [
    "mistral",
    "bored",
    "Lo de la confianza ya lo has dicho dos veces; necesito datos.",
  ],
  [
    "openai",
    "ponder",
    "A largo plazo, prohibirla del todo puede dejar a los alumnos lejos del mundo laboral.",
  ],
  [
    "mistral",
    "dizzy",
    "Primero era una ayuda, luego una prueba y ahora la empleabilidad… me pierdo.",
  ],
  [
    "openai",
    "random",
    "Giro inesperado: ¿y si cada alumno sorteara al empezar si usa IA o no?",
  ],
  [
    "mistral",
    "smug-bounce",
    "¡Entonces el examen mide la suerte! Punto para mí.",
  ],
  [
    "moderadora",
    "waiting-spin",
    "Damos una vuelta más a la idea antes de cerrar.",
  ],
  [
    "moderadora",
    "waiting-wrap",
    "Recapitulo: defensa oral, errores sembrados y fundamentos sin IA en primero.",
  ],
  [
    "moderadora",
    "waiting-wave",
    "Dejo en el aire cómo medir la comprensión sin un evaluador por alumno.",
  ],
  ["mistral", "sleep", "Propongo una pausa: el debate empieza a dar vueltas."],
  [
    "moderadora",
    "idle",
    "Cerramos aquí la sesión de prueba. A continuación, la conclusión.",
  ],
]

/** Idea clave subrayada de cada turno (fragmento literal de su texto). */
const CLAVES: string[] = [
  "¿prohibimos la IA en las pruebas prácticas",
  "se evalúe cómo la dirigimos",
  "qué parte del código entiende de verdad",
  "que explique cada decisión en voz alta",
  "exige tiempo y un evaluador por alumno",
  "diez minutos de defensa y una rúbrica común",
  "aporta evidencia de comprensión",
  "que el alumno justifique su código",
  "sabremos quién la revisa y quién copia",
  "es una forma ingeniosa de evaluar",
  "mide revisar y corregir, no solo escribir",
  "hay que dominar lo básico sin ayuda",
  "falla con quien aún no sabe leer código",
  "la IA solo maquilla las carencias",
  "centrémonos en el diseño de la prueba",
  "un código que nadie entiende",
  "Pido calma y argumentos",
  "la IA puede darle confianza",
  "necesito datos",
  "lejos del mundo laboral",
  "me pierdo",
  "si usa IA o no",
  "el examen mide la suerte",
  "Damos una vuelta más a la idea",
  "fundamentos sin IA en primero",
  "cómo medir la comprensión sin un evaluador por alumno",
  "el debate empieza a dar vueltas",
  "A continuación, la conclusión",
]

export interface TurnoDemo {
  orden: number
  ronda: number
  participante: Quien
  perfil?: PerfilId
  texto: string
  expresion: Expresion
  destacados: string[]
}

export const TURNOS_DEMO: TurnoDemo[] = GUION.map(
  ([quien, expresion, texto], i) => ({
    orden: i + 1,
    ronda: Math.floor(i / 10) + 1,
    participante: quien,
    perfil: quien === "moderadora" ? undefined : PERFILES_DEMO[quien],
    texto,
    expresion,
    destacados: [CLAVES[i]],
  })
)

export const MODERACION_DEMO: Moderacion = {
  acuerdos: [
    "El alumno debe poder justificar el código que entrega.",
    "Una defensa oral breve aporta evidencia de comprensión.",
  ],
  desacuerdos: [
    "OpenAI quiere pruebas con IA permitida; Mistral exige fundamentos sin IA en los primeros cursos.",
  ],
  cuestion_abierta:
    "¿Cómo medir la comprensión real sin necesitar un evaluador por alumno?",
  expresion: "success",
}
