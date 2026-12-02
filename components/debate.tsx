"use client"

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { readLines } from "@/lib/ai/stream"
import {
  MODERACION_DEMO,
  PERFILES_DEMO,
  PREGUNTA_DEMO,
  TURNOS_DEMO,
} from "@/lib/debate/demo"
import {
  ESQUEMA_MODERACION,
  type Expresion,
  mensajesParaTurno,
  type Moderacion,
  NOMBRE,
  NOMBRE_EXPRESION,
  ordenTurnos,
  type Participante,
  parseModeracion,
  PERFILES,
  type PerfilId,
  promptModeracion,
  RONDAS,
  SYSTEM_MODERADORA,
  type TurnoBase,
  validarConfig,
} from "@/lib/debate/perfiles"
import { ErrorStream, pedirTurno, streamReply } from "@/lib/debate/stream-reply"
import { hablar, type NivelVoz } from "@/lib/debate/voz"

import { AvatarIA, GESTO_PERFIL, type QuienIA } from "./avatar-ia"
import { GlassCard } from "./ui/glasscn/glass-card"

type Modo = "servidor" | "navegador"
type Quien = Participante | "moderadora"
type Filtro = "todos" | Quien

/** Turno tal como lo usa la interfaz (debate real o modo de prueba). */
interface TurnoUI {
  orden: number
  ronda: number
  /** Quién habla: lo identifica el servidor (o el guion del modo de prueba). */
  participante: Quien
  /** Personalidad elegida (la moderadora no tiene). */
  perfil?: PerfilId
  texto: string
  /** Expresión elegida por el modelo y validada; se reproduce con play(). */
  expresion: Expresion
  /** Fragmentos literales del texto que el modelo marca como importantes. */
  destacados?: string[]
  enCurso?: boolean
}

interface Sesion {
  pregunta: string
  perfiles: Record<Participante, PerfilId>
  rondas: number
  demo: boolean
}

const NOMBRE_IA: Record<Quien, string> = {
  openai: "OpenAI",
  mistral: "Mistral",
  moderadora: "DeepSeek",
}

/** Color de identidad de cada IA (texto, borde, anillo y punto). */
const ACENTO: Record<
  Quien,
  { texto: string; borde: string; anillo: string; punto: string }
> = {
  openai: {
    texto: "text-salvia",
    borde: "border-l-salvia",
    anillo: "ring-salvia",
    punto: "bg-salvia",
  },
  mistral: {
    texto: "text-marea",
    borde: "border-l-marea",
    anillo: "ring-marea",
    punto: "bg-marea",
  },
  moderadora: {
    texto: "text-ceniza",
    borde: "border-l-ceniza",
    anillo: "ring-ceniza",
    punto: "bg-ceniza",
  },
}

interface ErrorUI {
  parte?: string
  quien?: QuienIA
  mensaje: string
  detalles?: string[]
}

const ROMANO = ["", "I", "II", "III", "IV"]
const PAUSA_REPRODUCCION_MS = 4500

const SUGERENCIAS = [
  "¿Debería prohibirse el uso de IA en las pruebas prácticas de programación?",
  "¿Debería prohibirse el uso del móvil en los institutos?",
  "¿Debería ser gratuito el transporte público?",
  "¿Es mejor la jornada escolar continua que la partida?",
]

// Tinte del cristal de cada participante.
const TINTE: Record<Quien, string> = {
  openai: "dark:bg-abeto/25 dark:border-salvia/30",
  mistral: "dark:bg-pizarra/40 dark:border-white/15",
  moderadora: "dark:bg-white/[0.07] dark:border-ceniza/30",
}

/** true en pantallas estrechas (para adaptar el tamaño de los avatares). */
function useEstrecho() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(max-width: 640px)")
      mq.addEventListener("change", cb)
      return () => mq.removeEventListener("change", cb)
    },
    () => window.matchMedia("(max-width: 640px)").matches,
    () => false
  )
}

const etiqueta = "text-[0.65rem] tracking-[0.3em] text-salvia uppercase"

export function Debate({
  modelos,
  modoInicial = "servidor",
}: {
  modelos: Record<Participante | "ollama", string>
  /** En Vercel el servidor no llega a tu Ollama: se empieza en modo navegador. */
  modoInicial?: Modo
}) {
  // --- Configuración ---
  const [pregunta, setPregunta] = useState(SUGERENCIAS[0])
  const [perfiles, setPerfiles] = useState<Record<Participante, PerfilId>>({
    openai: "analitica",
    mistral: "esceptica",
  })
  // Personalidad cuyo gesto hace cada avatar (la elegida o la que se está
  // mirando con el ratón o el teclado); "n" fuerza repetir la animación.
  const [previa, setPrevia] = useState<
    Record<Participante, { perfil: PerfilId; n: number }>
  >({
    openai: { perfil: "analitica", n: 0 },
    mistral: { perfil: "esceptica", n: 0 },
  })
  const verGesto = (p: Participante, perfil: PerfilId) =>
    setPrevia((s) => ({ ...s, [p]: { perfil, n: s[p].n + 1 } }))
  const [rondas, setRondas] = useState(RONDAS.defecto)
  const [modo, setModo] = useState<Modo>(modoInicial)

  // --- Resultado ---
  const [sesion, setSesion] = useState<Sesion | null>(null)
  const [turnos, setTurnos] = useState<TurnoUI[]>([])
  const [moderacion, setModeracion] = useState<Moderacion | null>(null)
  const [moderando, setModerando] = useState(false)
  const [json, setJson] = useState("")
  const [error, setError] = useState<ErrorUI | null>(null)
  const [busy, setBusy] = useState(false)
  const [segundos, setSegundos] = useState(0)

  // --- Navegación (solo con los datos ya recibidos) ---
  const [filtro, setFiltro] = useState<Filtro>("todos")
  const [seleccionado, setSeleccionado] = useState<number | null>(null)
  /** true = mostrar siempre la última intervención (sigue al debate en vivo). */
  const [seguir, setSeguir] = useState(true)
  const [reproduciendo, setReproduciendo] = useState(false)

  // --- Voz ---
  const [voz, setVoz] = useState(true)
  /** Subrayar los fragmentos clave que marca cada modelo. */
  const [subrayar, setSubrayar] = useState(true)
  /** Qué se está leyendo en voz alta: el orden de un turno o la conclusión. */
  const [hablando, setHablando] = useState<number | "conclusion" | null>(null)
  const [avisoVoz, setAvisoVoz] = useState("")
  const vozRef = useRef<AbortController | null>(null)
  // Objeto estable y mutable: lo escribe el analizador de audio y lo lee el avatar.
  const [nivelVoz] = useState<NivelVoz>(() => ({ actual: 0 }))

  const abortRef = useRef<AbortController | null>(null)
  const resultadoRef = useRef<HTMLHeadingElement | null>(null)

  const visibles = useMemo(
    () =>
      filtro === "todos"
        ? turnos
        : turnos.filter((t) => t.participante === filtro),
    [turnos, filtro]
  )
  const pos =
    visibles.length === 0
      ? -1
      : seguir
        ? visibles.length - 1
        : Math.max(
            0,
            visibles.findIndex((t) => t.orden === seleccionado)
          )
  const actual = pos >= 0 ? visibles[pos] : undefined
  const esUltimo = pos === visibles.length - 1
  const estrecho = useEstrecho()

  // Quién está generando ahora (para el avatar "escribiendo"/"pensando").
  const escribiendo: Quien | null = !busy
    ? null
    : moderando
      ? "moderadora"
      : (ordenTurnos(sesion?.rondas ?? rondas, "openai")[turnos.length]
          ?.participante ?? null)
  const hayModeradora = turnos.some((t) => t.participante === "moderadora")

  function irA(i: number) {
    if (!visibles.length) return
    detenerVoz()
    const j = Math.min(Math.max(i, 0), visibles.length - 1)
    setSeleccionado(visibles[j].orden)
    setSeguir(j === visibles.length - 1)
    if (j === visibles.length - 1) setReproduciendo(false)
  }

  function cambiarFiltro(f: Filtro) {
    detenerVoz()
    setFiltro(f)
    const lista =
      f === "todos" ? turnos : turnos.filter((t) => t.participante === f)
    setSeleccionado(lista[0]?.orden ?? null)
    setSeguir(lista.length <= 1)
    setReproduciendo(false)
  }

  function alternarReproduccion() {
    detenerVoz()
    if (reproduciendo) return setReproduciendo(false)
    if (esUltimo) {
      setSeleccionado(visibles[0].orden)
      setSeguir(false)
    }
    setReproduciendo(true)
  }

  // --- Voz: leer un turno o la conclusión ---
  const conclusionTexto = moderacion
    ? `Conclusión de la moderadora. Acuerdos: ${moderacion.acuerdos.join(". ")}. Desacuerdos: ${moderacion.desacuerdos.join(". ")}. Cuestión abierta: ${moderacion.cuestion_abierta}`
    : ""

  async function decir(obj: TurnoUI | "conclusion", signal: AbortSignal) {
    const clave = obj === "conclusion" ? "conclusion" : obj.orden
    setHablando(clave)
    setAvisoVoz("")
    try {
      const modo = await hablar(
        obj === "conclusion"
          ? {
              texto: conclusionTexto,
              quien: "moderadora",
              signal,
              nivel: nivelVoz,
            }
          : {
              texto: obj.texto,
              quien: obj.participante,
              perfil: obj.perfil,
              signal,
              nivel: nivelVoz,
            }
      )
      if (modo === "navegador")
        setAvisoVoz(
          "La API de voz no respondió: se está usando la voz del navegador."
        )
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setAvisoVoz(`No se pudo reproducir la voz: ${(e as Error).message}`)
    } finally {
      setHablando((h) => (h === clave ? null : h))
    }
  }

  function detenerVoz() {
    vozRef.current?.abort()
    vozRef.current = null
    setHablando(null)
  }

  /** Botón Escuchar / Detener (turno actual o conclusión). */
  function escuchar(obj: TurnoUI | "conclusion") {
    const clave = obj === "conclusion" ? "conclusion" : obj.orden
    const yaHablaba = hablando === clave
    setReproduciendo(false)
    detenerVoz()
    if (yaHablaba) return
    const ac = new AbortController()
    vozRef.current = ac
    void decir(obj, ac.signal)
  }

  // Al desmontar, se corta cualquier audio.
  useEffect(() => () => vozRef.current?.abort(), [])

  // Reproducción automática. Sin voz avanza cada pocos segundos; con voz lee
  // el turno y avanza cuando termina el audio. Se detiene en el último turno
  // o al iniciar otro debate.
  useEffect(() => {
    if (!reproduciendo || !actual) return
    let cancelado = false
    let t: ReturnType<typeof setTimeout> | undefined
    const ac = new AbortController()
    const avanzar = () => {
      if (cancelado) return
      if (pos >= visibles.length - 1) return setReproduciendo(false)
      const j = pos + 1
      setSeleccionado(visibles[j].orden)
      setSeguir(j === visibles.length - 1)
      if (!voz && j === visibles.length - 1) setReproduciendo(false)
    }
    if (voz) {
      Promise.resolve()
        .then(() => decir(actual, ac.signal))
        .then(() => {
          if (!cancelado) t = setTimeout(avanzar, 700)
        })
    } else {
      t = setTimeout(avanzar, PAUSA_REPRODUCCION_MS)
    }
    return () => {
      cancelado = true
      ac.abort()
      if (t) clearTimeout(t)
    }
    // decir() solo usa refs y setters; no debe reiniciar la reproducción.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reproduciendo, pos, visibles, voz, actual])

  // Cronómetro mientras el debate está en curso.
  useEffect(() => {
    if (!busy) return
    const inicio = Date.now()
    const t = setInterval(
      () => setSegundos(Math.floor((Date.now() - inicio) / 1000)),
      1000
    )
    return () => clearInterval(t)
  }, [busy])

  const preguntaValida = pregunta.trim().length > 0

  async function debatir() {
    // Una pregunta vacía o con solo espacios no genera ninguna petición.
    if (busy || !preguntaValida) return
    setTurnos([])
    setModeracion(null)
    setModerando(false)
    setJson("")
    setError(null)
    setSegundos(0)
    // Reinicio de la navegación.
    setFiltro("todos")
    setSeleccionado(null)
    setSeguir(true)
    setReproduciendo(false)
    detenerVoz()
    setSesion({ pregunta: pregunta.trim(), perfiles, rondas, demo: false })
    setBusy(true)
    const ac = new AbortController()
    abortRef.current = ac
    setTimeout(() => {
      resultadoRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      })
      resultadoRef.current?.focus({ preventScroll: true })
    }, 60)
    try {
      if (modo === "servidor") await enServidor(ac.signal)
      else await enNavegador(ac.signal)
    } catch (e) {
      if ((e as Error).name === "AbortError") return
      setError({
        parte: e instanceof ErrorStream ? NOMBRE[e.proveedor] : undefined,
        quien: e instanceof ErrorStream ? quienDe(e.proveedor) : undefined,
        mensaje: (e as Error).message,
      })
    } finally {
      setBusy(false)
      setModerando(false)
      abortRef.current = null
    }
  }

  // Modo servidor: POST /api/debate con "stream": true. Las intervenciones
  // llegan una a una (NDJSON) y se pueden leer mientras DeepSeek modera.
  async function enServidor(signal: AbortSignal) {
    const res = await fetch("/api/debate", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pregunta: pregunta.trim(),
        perfiles,
        rondas,
        stream: true,
      }),
    })
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}))
      setJson(JSON.stringify(data, null, 2))
      setError(errorDe(data, res.status))
      return
    }
    for await (const linea of readLines(res.body)) {
      const ev = JSON.parse(linea)
      if (ev.tipo === "turno") {
        setTurnos((ts) => [...ts, ev.turno])
      } else if (ev.tipo === "moderando") {
        setModerando(true)
      } else if (ev.tipo === "fin") {
        setModeracion(ev.resultado.moderacion)
        setJson(JSON.stringify(ev.resultado, null, 2))
      } else if (ev.tipo === "error") {
        if (Array.isArray(ev.turnos)) setTurnos(ev.turnos)
        setJson(JSON.stringify(ev, null, 2))
        setError(errorDe(ev, ev.status))
      }
    }
  }

  // Modo navegador (Vercel): el cliente orquesta los turnos; OpenAI y Mistral
  // pasan por el servidor y DeepSeek se llama directamente a tu Ollama local.
  async function enNavegador(signal: AbortSignal) {
    const v = validarConfig({ pregunta, perfiles, rondas })
    if (!v.ok) {
      setError({ mensaje: "Configuración no válida.", detalles: v.errores })
      return
    }
    const cfg = v.config
    const hechos: (TurnoUI & TurnoBase)[] = []
    for (const { ronda, participante } of ordenTurnos(cfg.rondas, cfg.inicia)) {
      const perfil = cfg.perfiles[participante]
      const msgs = mensajesParaTurno(cfg.pregunta, hechos, participante)
      // El modelo devuelve texto + expresión; el servidor la valida.
      const r = await pedirTurno(participante, msgs, perfil, signal)
      hechos.push({
        orden: hechos.length + 1,
        ronda,
        participante,
        perfil,
        texto: r.texto,
        expresion: r.expresion,
        destacados: r.destacados,
      })
      setTurnos([...hechos])
    }

    setModerando(true)
    let salida = ""
    for await (const trozo of streamReply(
      "ollama",
      [{ role: "user", content: promptModeracion(cfg.pregunta, hechos) }],
      signal,
      { system: SYSTEM_MODERADORA, format: ESQUEMA_MODERACION }
    )) {
      salida += trozo
    }
    const m = parseModeracion(salida)
    if (!m) {
      throw new ErrorStream(
        "ollama",
        "DeepSeek no devolvió una síntesis válida (JSON con acuerdos, desacuerdos y cuestión abierta)."
      )
    }
    setModeracion(m)
  }

  /**
   * MODO DE PRUEBA: carga un debate de ejemplo con un turno por cada una de
   * las 28 expresiones. Usa el mismo estado y la misma reproducción que un
   * debate real (no llama a ninguna API).
   */
  function cargarDemo() {
    if (busy) return
    detenerVoz()
    setError(null)
    setModerando(false)
    setFiltro("todos")
    setReproduciendo(false)
    setTurnos(TURNOS_DEMO.map((t) => ({ ...t })))
    setModeracion(MODERACION_DEMO)
    setJson(
      JSON.stringify(
        { turnos: TURNOS_DEMO, moderacion: MODERACION_DEMO },
        null,
        2
      )
    )
    setSeleccionado(TURNOS_DEMO[0].orden)
    setSeguir(false)
    setSesion({
      pregunta: PREGUNTA_DEMO,
      perfiles: PERFILES_DEMO,
      rondas: 3,
      demo: true,
    })
    setTimeout(() => {
      resultadoRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      })
      resultadoRef.current?.focus({ preventScroll: true })
    }, 60)
  }

  const hayResultado =
    busy || turnos.length > 0 || moderacion !== null || error !== null

  return (
    <div className="flex flex-col gap-12">
      {/* --- 1. Configuración ------------------------------------------- */}
      <GlassCard
        glassVariant="liquid-refract"
        liquidProps={{ refraction: 38, blur: 7, saturation: 1.6, bezel: 0.3 }}
        surfaceClassName="rounded-3xl bg-white/[0.05] shadow-[0_30px_70px_-30px_rgba(0,0,0,0.7)]"
        className="brillo-cristal relative gap-8 rounded-3xl p-5 text-base sm:p-8"
        aria-labelledby="titulo-config"
      >
        <h2 id="titulo-config" className="sr-only">
          Configuración del debate
        </h2>

        <div className="flex flex-col gap-3">
          <label htmlFor="pregunta" className={etiqueta}>
            La cuestión
          </label>
          <textarea
            id="pregunta"
            rows={2}
            maxLength={500}
            aria-describedby="ayuda-pregunta"
            aria-invalid={!preguntaValida}
            className="neu-hundido field-sizing-content min-h-[4.5rem] w-full resize-none rounded-2xl px-4 py-3 font-serif text-lg leading-snug text-ceniza placeholder:text-ceniza/35 focus:outline-none sm:text-xl"
            placeholder="Escribe una pregunta para debatir…"
            value={pregunta}
            onChange={(e) => setPregunta(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                void debatir()
              }
            }}
          />
          <p id="ayuda-pregunta" className="text-xs text-ceniza/55">
            {preguntaValida
              ? "Ctrl + Enter para empezar."
              : "Escribe una pregunta: no se puede debatir una pregunta vacía."}
          </p>
          <div className="flex flex-wrap gap-2">
            {SUGERENCIAS.filter((s) => s !== pregunta).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPregunta(s)}
                disabled={busy}
                className="neu-elevado neu-boton rounded-full px-3 py-1.5 text-left text-xs text-ceniza/70"
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-8 md:grid-cols-2">
          {(["openai", "mistral"] as const).map((p) => (
            <fieldset key={p} className="flex min-w-0 flex-col gap-3">
              <legend className="mb-3 flex w-full items-center gap-3">
                <AvatarIA
                  quien={p}
                  size={56}
                  gesto={GESTO_PERFIL[previa[p].perfil].accion}
                  gestoClave={previa[p].n}
                />
                <span className="flex flex-col">
                  <span className="font-serif text-xl">
                    Personalidad de {NOMBRE[p]}
                  </span>
                  <span className="font-mono text-[0.65rem] text-ceniza/45">
                    {modelos[p]}
                  </span>
                </span>
              </legend>
              <div
                role="radiogroup"
                aria-label={`Personalidad de ${NOMBRE[p]}`}
                aria-describedby={`desc-${p}`}
                className="flex flex-wrap gap-2"
              >
                {Object.values(PERFILES).map((pf) => (
                  <label
                    key={pf.id}
                    className="cursor-pointer"
                    onMouseEnter={() => !busy && verGesto(p, pf.id as PerfilId)}
                    onMouseLeave={() =>
                      previa[p].perfil !== perfiles[p] &&
                      verGesto(p, perfiles[p])
                    }
                  >
                    <input
                      type="radio"
                      name={`perfil-${p}`}
                      value={pf.id}
                      checked={perfiles[p] === pf.id}
                      disabled={busy}
                      onChange={() => {
                        setPerfiles((s) => ({ ...s, [p]: pf.id as PerfilId }))
                        verGesto(p, pf.id as PerfilId)
                      }}
                      onFocus={() => verGesto(p, pf.id as PerfilId)}
                      className="peer sr-only"
                    />
                    <span className="neu-elevado neu-boton inline-block rounded-full px-3 py-1.5 text-xs text-ceniza/75 peer-checked:font-semibold peer-checked:ring-1 peer-checked:ring-salvia/70 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
                      {pf.nombre}
                    </span>
                  </label>
                ))}
              </div>
              <p
                id={`desc-${p}`}
                aria-live="polite"
                className="neu-hundido min-h-14 rounded-xl px-3 py-2 text-sm text-ceniza/80"
              >
                <strong className="font-medium text-salvia">
                  {PERFILES[perfiles[p]].nombre}:
                </strong>{" "}
                {PERFILES[perfiles[p]].descripcion}
                <span className="mt-1 block text-xs text-ceniza/50">
                  Su avatar {GESTO_PERFIL[perfiles[p]].texto}.
                </span>
              </p>
            </fieldset>
          ))}
        </div>

        <div className="flex flex-col gap-6 border-t border-ceniza/10 pt-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap gap-6">
            <Segmentado
              titulo="Rondas"
              valor={String(rondas)}
              deshabilitado={busy}
              opciones={Array.from(
                { length: RONDAS.max - RONDAS.min + 1 },
                (_, i) => {
                  const n = RONDAS.min + i
                  return {
                    valor: String(n),
                    texto: ROMANO[n],
                    etiqueta: `${n} ${n === 1 ? "ronda" : "rondas"}`,
                  }
                }
              )}
              onChange={(v) => setRondas(Number(v))}
            />
            <Segmentado
              titulo="Voz"
              valor={voz ? "si" : "no"}
              opciones={[
                { valor: "si", texto: "🔊 Con voz", etiqueta: "Con voz" },
                { valor: "no", texto: "Sin voz" },
              ]}
              onChange={(v) => {
                if (v === "no") detenerVoz()
                setVoz(v === "si")
              }}
            />
            <Segmentado
              titulo="Ejecución"
              valor={modo}
              deshabilitado={busy}
              opciones={[
                { valor: "servidor", texto: "Servidor" },
                { valor: "navegador", texto: "Navegador → Ollama" },
              ]}
              onChange={(v) => setModo(v as Modo)}
            />
          </div>

          <div className="flex flex-wrap gap-3">
            {busy && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="neu-elevado neu-boton rounded-full px-5 py-2.5 text-sm text-ceniza/80"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              onClick={cargarDemo}
              disabled={busy}
              title="Debate de ejemplo con un turno por cada expresión, sin llamar a las APIs"
              className="neu-elevado neu-boton rounded-full px-5 py-2.5 text-sm text-ceniza/85"
            >
              Modo de prueba · 28 expresiones
            </button>
            <button
              type="button"
              onClick={debatir}
              disabled={busy || !preguntaValida}
              aria-busy={busy}
              className="neu-primario neu-boton rounded-full px-6 py-2.5 text-sm font-semibold"
            >
              {busy ? "Generando debate…" : "Empezar debate →"}
            </button>
          </div>
        </div>
      </GlassCard>

      {/* --- 2. Debate y síntesis --------------------------------------- */}
      {hayResultado && (
        <section
          className="flex flex-col gap-8"
          aria-labelledby="titulo-sesion"
        >
          <div className="text-center">
            <p className={etiqueta}>Sesión</p>
            <h2
              id="titulo-sesion"
              ref={resultadoRef}
              tabIndex={-1}
              className="mx-auto mt-2 max-w-2xl scroll-mt-8 font-serif text-2xl leading-tight text-balance focus:outline-none sm:text-3xl"
            >
              «{sesion?.pregunta ?? pregunta.trim()}»
            </h2>
            {sesion?.demo && (
              <p className="neu-hundido mx-auto mt-3 w-fit rounded-full px-3 py-1 text-xs text-salvia">
                Modo de prueba: 28 turnos, uno por expresión · sin llamadas a
                las APIs
              </p>
            )}
          </div>

          {busy && turnos.length === 0 && !error && (
            <Espera
              quienes={["openai", "moderadora", "mistral"]}
              texto="Preparando la primera intervención"
              detalle={`${segundos} s`}
            />
          )}

          {turnos.length > 0 && (
            <GlassCard
              glassVariant="frosted"
              className="brillo-cristal relative gap-6 rounded-3xl p-4 text-base sm:p-6 dark:border-white/15 dark:bg-white/[0.06]"
              role="group"
              aria-label="Intervenciones del debate"
              onKeyDown={(e) => {
                if (e.target instanceof HTMLTextAreaElement) return
                if (e.key === "ArrowLeft") irA(pos - 1)
                if (e.key === "ArrowRight") irA(pos + 1)
              }}
            >
              {/* Escenario: los tres avatares; el del turno visible habla */}
              <Escenario
                turno={actual}
                escribiendo={escribiendo}
                hablando={hablando !== null && hablando === actual?.orden}
                nivel={nivelVoz}
                perfiles={sesion?.perfiles ?? perfiles}
                estrecho={estrecho}
              />

              {/* Barra: filtro y contador */}
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <Segmentado
                  titulo="Mostrar"
                  valor={filtro}
                  opciones={[
                    { valor: "todos", texto: "Todos" },
                    { valor: "openai", texto: NOMBRE.openai },
                    { valor: "mistral", texto: NOMBRE.mistral },
                    ...(hayModeradora
                      ? [{ valor: "moderadora", texto: "DeepSeek" }]
                      : []),
                  ]}
                  onChange={(v) => cambiarFiltro(v as Filtro)}
                />
                <p
                  className="neu-hundido rounded-full px-4 py-2 text-sm text-ceniza"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {visibles.length ? (
                    <>
                      Turno <strong>{pos + 1}</strong> de{" "}
                      <strong>{visibles.length}</strong>
                      {busy && !moderando && filtro === "todos" ? "…" : ""}
                      {actual && (
                        <span className="sr-only">
                          . Habla {NOMBRE_IA[actual.participante]}, expresión{" "}
                          {NOMBRE_EXPRESION[actual.expresion]}
                        </span>
                      )}
                    </>
                  ) : (
                    "Sin intervenciones de este participante todavía"
                  )}
                </p>
              </div>

              {actual && (
                <Intervencion
                  key={actual.orden}
                  turno={actual}
                  subrayar={subrayar}
                />
              )}

              {/* Línea de tiempo */}
              {visibles.length > 1 && (
                <ol className="flex flex-wrap justify-center gap-2">
                  {visibles.map((t, i) => (
                    <li key={t.orden}>
                      <button
                        type="button"
                        onClick={() => irA(i)}
                        aria-label={`Ir al turno ${i + 1}: ${NOMBRE_IA[t.participante]}`}
                        aria-current={i === pos ? "step" : undefined}
                        className={`block h-2.5 rounded-full transition-all ${ACENTO[t.participante].punto} ${
                          i === pos
                            ? "w-8 opacity-100"
                            : "w-2.5 opacity-45 hover:opacity-80"
                        }`}
                      />
                    </li>
                  ))}
                </ol>
              )}

              {/* Controles */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => irA(pos - 1)}
                  disabled={pos <= 0}
                  className="neu-elevado neu-boton rounded-full px-4 py-2 text-sm text-ceniza/85"
                >
                  ← Anterior
                </button>
                <button
                  type="button"
                  onClick={alternarReproduccion}
                  disabled={visibles.length < 2}
                  aria-pressed={reproduciendo}
                  className="neu-elevado neu-boton min-w-32 rounded-full px-4 py-2 text-sm text-ceniza/85"
                >
                  {reproduciendo
                    ? "❚❚ Pausar"
                    : voz
                      ? "▶ Reproducir con voz"
                      : "▶ Reproducir"}
                </button>
                <button
                  type="button"
                  onClick={() => irA(pos + 1)}
                  disabled={esUltimo}
                  className="neu-elevado neu-boton rounded-full px-4 py-2 text-sm text-ceniza/85"
                >
                  Siguiente →
                </button>
                {voz && actual && !actual.enCurso && (
                  <button
                    type="button"
                    onClick={() => escuchar(actual)}
                    aria-pressed={hablando === actual.orden}
                    className="neu-elevado neu-boton rounded-full px-4 py-2 text-sm text-ceniza/85"
                  >
                    {hablando === actual.orden
                      ? "■ Detener voz"
                      : "🔊 Escuchar"}
                  </button>
                )}
              </div>
              {avisoVoz && (
                <p className="text-center text-xs text-salvia" role="status">
                  {avisoVoz}
                </p>
              )}
              <div className="-mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[0.7rem] text-ceniza/55">
                <button
                  type="button"
                  onClick={() => setSubrayar((v) => !v)}
                  aria-pressed={subrayar}
                  className="neu-elevado neu-boton rounded-full px-3 py-1 text-[0.7rem] text-ceniza/80"
                >
                  {subrayar ? "Subrayado: activado" : "Subrayado: desactivado"}
                </button>
                <span>
                  <mark className="subrayado-clave">Subrayado</mark>: ideas
                  clave que marca cada modelo.
                </span>
                <span>También puedes usar las flechas ← → del teclado.</span>
              </div>
            </GlassCard>
          )}

          {busy && turnos.length > 0 && !moderando && !error && (
            <p className="text-center text-sm text-ceniza/60" role="status">
              Generando la siguiente intervención… · {segundos} s
            </p>
          )}

          {moderando && !moderacion && !error && (
            <Espera
              quienes={["moderadora"]}
              texto="La moderadora está preparando la conclusión"
              detalle={`DeepSeek (${modelos.ollama}) en tu ordenador · ${segundos} s. Ya puedes recorrer las intervenciones.`}
            />
          )}

          {error && (
            <GlassCard
              glassVariant="frosted"
              role="alert"
              className="brillo-cristal relative gap-4 rounded-3xl p-5 text-base sm:flex-row sm:items-start dark:border-salvia/40 dark:bg-abeto/20"
            >
              {error.quien && (
                <AvatarIA quien={error.quien} size={60} estado="error" />
              )}
              <div className="flex flex-1 flex-col gap-2">
                <p className={etiqueta}>Incidencia</p>
                <p className="font-serif text-2xl">
                  {error.parte
                    ? `Ha fallado ${error.parte}`
                    : "No se pudo completar el debate"}
                </p>
                <p className="text-sm whitespace-pre-wrap text-ceniza/85">
                  {error.mensaje}
                </p>
                {error.detalles?.length ? (
                  <ul className="list-disc pl-5 text-sm text-ceniza/75">
                    {error.detalles.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={debatir}
                    disabled={busy || !preguntaValida}
                    className="neu-primario neu-boton rounded-full px-5 py-2 text-sm font-semibold"
                  >
                    ↻ Reintentar
                  </button>
                  <span className="text-xs text-ceniza/55">
                    Se conservan la pregunta y las personalidades.
                  </span>
                </div>
              </div>
            </GlassCard>
          )}

          {moderacion && (
            <Conclusion
              moderacion={moderacion}
              modelo={modelos.ollama}
              voz={voz}
              hablando={hablando === "conclusion"}
              nivel={nivelVoz}
              onEscuchar={() => escuchar("conclusion")}
            />
          )}

          {json && (
            <GlassCard
              glassVariant="subtle"
              className="gap-0 rounded-2xl px-5 py-3 text-ceniza/65 dark:border-white/10"
            >
              <details>
                <summary className="cursor-pointer text-xs tracking-[0.25em] uppercase marker:text-salvia">
                  {sesion?.demo
                    ? "Datos del debate de ejemplo"
                    : "Respuesta JSON de /api/debate"}
                </summary>
                <pre className="mt-3 max-h-96 overflow-auto font-mono text-[0.7rem] leading-relaxed whitespace-pre-wrap text-ceniza/75">
                  {json}
                </pre>
              </details>
            </GlassCard>
          )}
        </section>
      )}
    </div>
  )
}

/**
 * Texto de una intervención con los fragmentos clave subrayados. Los
 * fragmentos ya vienen validados del servidor (aparecen tal cual en el texto).
 */
function TextoSubrayado({
  texto,
  destacados = [],
}: {
  texto: string
  destacados?: string[]
}) {
  const minus = texto.toLowerCase()
  const tramos = destacados
    .map((f) => {
      const i = minus.indexOf(f.toLowerCase())
      return i < 0 ? null : ([i, i + f.length] as const)
    })
    .filter((x): x is readonly [number, number] => x !== null)
    .sort((a, b) => a[0] - b[0])
  const partes: React.ReactNode[] = []
  let cursor = 0
  for (const [a, b] of tramos) {
    if (a < cursor) continue // solapado: se ignora
    if (a > cursor) partes.push(texto.slice(cursor, a))
    partes.push(
      <mark key={a} className="subrayado-clave">
        {texto.slice(a, b)}
      </mark>
    )
    cursor = b
  }
  partes.push(texto.slice(cursor))
  return <>{partes}</>
}

function Intervencion({
  turno: t,
  subrayar,
}: {
  turno: TurnoUI
  subrayar: boolean
}) {
  const ac = ACENTO[t.participante]
  return (
    <GlassCard
      glassVariant="liquid"
      className={`aparecer brillo-cristal relative gap-4 rounded-2xl border-l-4 p-5 text-base sm:p-6 ${ac.borde} ${TINTE[t.participante]}`}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`size-2.5 rounded-full ${ac.punto}`} aria-hidden />
        <h3 className={`font-serif text-2xl ${ac.texto}`}>
          {NOMBRE_IA[t.participante]}
        </h3>
        {t.participante === "moderadora" ? (
          <span className="neu-hundido rounded-full px-3 py-1 text-xs text-ceniza">
            Moderadora
          </span>
        ) : (
          t.perfil && (
            <span className="neu-hundido rounded-full px-3 py-1 text-xs text-salvia">
              Personalidad: {PERFILES[t.perfil].nombre}
            </span>
          )
        )}
        <span className="text-xs text-ceniza/55">Ronda {ROMANO[t.ronda]}</span>
        <span
          className="neu-hundido ml-auto rounded-full px-3 py-1 font-mono text-[0.7rem] text-ceniza/80"
          title="Expresión elegida por el modelo para su avatar"
        >
          {NOMBRE_EXPRESION[t.expresion]} · {t.expresion}
        </span>
      </header>
      <p className="text-[0.95rem] leading-relaxed whitespace-pre-wrap text-ceniza/95">
        {subrayar ? (
          <TextoSubrayado texto={t.texto} destacados={t.destacados} />
        ) : (
          t.texto
        )}
      </p>
      {subrayar && t.destacados?.length ? (
        <p className="sr-only">Ideas clave: {t.destacados.join("; ")}.</p>
      ) : null}
    </GlassCard>
  )
}

/**
 * Escenario con los tres avatares. El del turno visible se resalta, lleva la
 * etiqueta «Habla» (también con movimiento reducido) y reproduce
 * avatar.play(turno.expresion). Al avanzar o retroceder cambia de avatar y
 * vuelve a reproducir la expresión del turno mostrado.
 */
function Escenario({
  turno,
  escribiendo,
  hablando,
  nivel,
  perfiles,
  estrecho,
}: {
  turno?: TurnoUI
  escribiendo: Quien | null
  hablando: boolean
  nivel: NivelVoz
  perfiles: Record<Participante, PerfilId>
  estrecho: boolean
}) {
  const orden: Quien[] = ["openai", "moderadora", "mistral"]
  return (
    <ol
      className="grid grid-cols-3 items-end gap-2 sm:gap-4"
      aria-label="Participantes"
    >
      {orden.map((q) => {
        const activo = turno?.participante === q
        const generando = escribiendo === q && !activo
        const tam =
          q === "moderadora" ? (estrecho ? 56 : 84) : estrecho ? 48 : 68
        return (
          <li
            key={q}
            aria-current={activo ? "true" : undefined}
            className={`flex min-w-0 flex-col items-center gap-1.5 rounded-2xl px-1 py-3 text-center transition-all duration-300 motion-reduce:transition-none ${
              activo
                ? `neu-hundido ring-2 ${ACENTO[q].anillo}`
                : "opacity-60 saturate-[0.7]"
            }`}
          >
            <AvatarIA
              quien={q}
              size={tam}
              estado={
                activo && hablando
                  ? "hablando"
                  : generando
                    ? "pensando"
                    : "reposo"
              }
              gesto={activo ? turno?.expresion : undefined}
              gestoClave={activo ? `t${turno?.orden}` : "inactivo"}
              nivel={activo && hablando ? nivel : undefined}
            />
            <span
              className={`font-serif text-base leading-tight sm:text-lg ${ACENTO[q].texto}`}
            >
              {NOMBRE_IA[q]}
            </span>
            <span className="max-w-full truncate text-[0.65rem] text-ceniza/65 sm:text-xs">
              {q === "moderadora" ? (
                <span className="rounded-full bg-ceniza/15 px-2 py-0.5 font-medium tracking-wide text-ceniza uppercase">
                  Moderadora
                </span>
              ) : (
                PERFILES[perfiles[q]].nombre
              )}
            </span>
            <span
              className={`min-h-5 text-[0.7rem] font-semibold ${activo ? ACENTO[q].texto : "text-ceniza/55"}`}
            >
              {activo
                ? "● Habla"
                : generando
                  ? q === "moderadora"
                    ? "preparando conclusión…"
                    : "escribiendo…"
                  : ""}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function Conclusion({
  moderacion: m,
  modelo,
  voz,
  hablando,
  nivel,
  onEscuchar,
}: {
  moderacion: Moderacion
  modelo: string
  voz: boolean
  hablando: boolean
  nivel: NivelVoz
  onEscuchar: () => void
}) {
  return (
    <GlassCard
      glassVariant="liquid-refract"
      liquidProps={{ refraction: 30, blur: 8, saturation: 1.7, bezel: 0.28 }}
      surfaceClassName="aparecer rounded-3xl bg-salvia/[0.12] ring-1 ring-salvia/45 shadow-[0_0_70px_-20px_rgba(132,169,140,0.6),0_30px_60px_-30px_rgba(0,0,0,0.7)]"
      className="brillo-cristal relative gap-0 rounded-3xl p-6 text-base text-ceniza sm:p-10"
      role="region"
      aria-labelledby="titulo-conclusion"
    >
      <header className="flex flex-col items-center gap-2 text-center">
        <AvatarIA
          quien="moderadora"
          size={84}
          estado={hablando ? "hablando" : "reposo"}
          gesto={m.expresion}
          gestoClave="conclusion"
          nivel={hablando ? nivel : undefined}
        />
        <p className="font-serif text-xl text-ceniza">DeepSeek</p>
        <p className="neu-hundido rounded-full px-3 py-1 text-[0.65rem] tracking-[0.3em] text-salvia uppercase">
          Moderadora
        </p>
        <h3 id="titulo-conclusion" className="font-serif text-4xl">
          Conclusión
        </h3>
        <p className="font-mono text-[0.65rem] text-ceniza/50">
          {modelo} · Ollama · expresión {NOMBRE_EXPRESION[m.expresion]} (
          {m.expresion})
        </p>
        {voz && (
          <button
            type="button"
            onClick={onEscuchar}
            aria-pressed={hablando}
            className="neu-elevado neu-boton mt-2 rounded-full px-4 py-2 text-sm text-ceniza/85"
          >
            {hablando ? "■ Detener voz" : "🔊 Escuchar la conclusión"}
          </button>
        )}
      </header>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <Lista titulo="Acuerdos" simbolo="∴" items={m.acuerdos} />
        <Lista titulo="Desacuerdos" simbolo="≠" items={m.desacuerdos} />
      </div>

      <blockquote className="neu-hundido mt-8 rounded-2xl px-5 py-6 text-center">
        <p className={etiqueta}>Cuestión abierta</p>
        <p className="mx-auto mt-3 max-w-2xl font-serif text-xl leading-snug text-balance sm:text-2xl">
          «{m.cuestion_abierta}»
        </p>
      </blockquote>
    </GlassCard>
  )
}

function Lista({
  titulo,
  simbolo,
  items,
}: {
  titulo: string
  simbolo: string
  items: string[]
}) {
  return (
    <div className="neu-elevado rounded-2xl p-5">
      <h4 className="flex items-center gap-2 border-b border-ceniza/10 pb-2 font-serif text-2xl">
        <span className="text-salvia" aria-hidden>
          {simbolo}
        </span>{" "}
        {titulo}
      </h4>
      <ul className="mt-3 flex flex-col gap-3">
        {items.length ? (
          items.map((it, i) => (
            <li
              key={i}
              className="flex gap-3 text-sm leading-relaxed text-ceniza/90"
            >
              <span
                className="w-7 shrink-0 font-serif text-lg leading-none text-salvia"
                aria-hidden
              >
                {ROMANO[i + 1] || i + 1}
              </span>
              <span>{it}</span>
            </li>
          ))
        ) : (
          <li className="text-sm text-ceniza/55 italic">Ninguno señalado.</li>
        )}
      </ul>
    </div>
  )
}

function quienDe(parte: string): QuienIA {
  return parte === "openai" || parte === "mistral" ? parte : "moderadora"
}

function errorDe(
  data: {
    error?: {
      proveedor?: string
      parte?: string
      mensaje?: string
      tipo?: string
      detalles?: string[]
    }
  },
  status: number
): ErrorUI {
  const e = data.error
  return {
    parte: e?.proveedor,
    quien: e?.parte ? quienDe(e.parte) : undefined,
    mensaje: `${e?.mensaje ?? `HTTP ${status}`}${e?.tipo ? ` [${e.tipo}]` : ""}`,
    detalles: e?.detalles,
  }
}

function Espera({
  quienes,
  texto,
  detalle,
}: {
  quienes: QuienIA[]
  texto: string
  detalle: string
}) {
  return (
    <div
      className="aparecer flex flex-col items-center gap-4 py-6 text-center"
      role="status"
    >
      <div className="flex items-end gap-5" aria-hidden>
        {quienes.map((q) => (
          <AvatarIA
            key={q}
            quien={q}
            size={q === "moderadora" && quienes.length > 1 ? 84 : 64}
            estado="pensando"
          />
        ))}
      </div>
      <p className="font-serif text-xl">{texto}</p>
      <p className="max-w-md text-xs text-ceniza/60">{detalle}</p>
    </div>
  )
}

function Segmentado({
  titulo,
  valor,
  opciones,
  onChange,
  deshabilitado = false,
}: {
  titulo: string
  valor: string
  opciones: { valor: string; texto: string; etiqueta?: string }[]
  onChange: (v: string) => void
  deshabilitado?: boolean
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className={etiqueta} id={`seg-${titulo}`}>
        {titulo}
      </span>
      <div
        role="group"
        aria-labelledby={`seg-${titulo}`}
        className="neu-hundido flex flex-wrap gap-1 rounded-3xl p-1"
      >
        {opciones.map((o) => {
          const activo = valor === o.valor
          return (
            <button
              key={o.valor}
              type="button"
              aria-pressed={activo}
              aria-label={o.etiqueta}
              disabled={deshabilitado}
              onClick={() => onChange(o.valor)}
              className={`rounded-full px-4 py-1.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
                activo
                  ? "neu-elevado font-medium text-salvia"
                  : "text-ceniza/60 hover:text-ceniza"
              }`}
            >
              {o.texto}
            </button>
          )
        })}
      </div>
    </div>
  )
}
