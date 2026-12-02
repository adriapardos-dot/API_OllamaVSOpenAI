"use client"

import { useEffect, useRef, useState } from "react"

import {
  ESQUEMA_MODERACION,
  mensajesParaTurno,
  type Moderacion,
  NOMBRE,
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
import { ErrorStream, streamReply } from "@/lib/debate/stream-reply"

type Modo = "servidor" | "navegador"

interface TurnoUI extends TurnoBase {
  ronda: number
  modelo?: string
  enCurso?: boolean
}

interface ErrorUI {
  parte?: string
  mensaje: string
  detalles?: string[]
}

const ROMANO = ["", "I", "II", "III", "IV"]

const SUGERENCIAS = [
  "¿Debería prohibirse el uso del móvil en los institutos?",
  "¿La inteligencia artificial destruirá más empleos de los que cree?",
  "¿Debería ser gratuito el transporte público?",
  "¿Es ético comer carne en el siglo XXI?",
]

// Estilo de cada participante dentro de la paleta.
const ESTILO: Record<
  Participante,
  {
    inicial: string
    avatar: string
    burbuja: string
    lado: string
    cabecera: string
  }
> = {
  openai: {
    inicial: "O",
    avatar: "bg-crema text-vino",
    burbuja: "bg-cereza/45 border-granate/40 rounded-tl-sm",
    lado: "sm:mr-14",
    cabecera: "",
  },
  mistral: {
    inicial: "M",
    avatar: "bg-granate text-crema",
    burbuja: "bg-caoba-2/80 border-vino/60 rounded-tr-sm",
    lado: "sm:ml-14 sm:flex-row-reverse sm:text-right",
    cabecera: "sm:flex-row-reverse sm:justify-start",
  },
}

const panel =
  "rounded-3xl border border-cereza/60 bg-caoba-2/50 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] backdrop-blur-sm"

const etiqueta = "text-[0.65rem] tracking-[0.3em] text-rosa/80 uppercase"

export function Debate({
  modelos,
}: {
  modelos: Record<Participante | "ollama", string>
}) {
  const [pregunta, setPregunta] = useState(SUGERENCIAS[0])
  const [perfiles, setPerfiles] = useState<Record<Participante, PerfilId>>({
    openai: "optimista",
    mistral: "esceptico",
  })
  const [rondas, setRondas] = useState(RONDAS.defecto)
  const [modo, setModo] = useState<Modo>("servidor")
  const [turnos, setTurnos] = useState<TurnoUI[]>([])
  const [moderacion, setModeracion] = useState<Moderacion | null>(null)
  const [moderando, setModerando] = useState(false)
  const [json, setJson] = useState("")
  const [error, setError] = useState<ErrorUI | null>(null)
  const [busy, setBusy] = useState(false)
  const [segundos, setSegundos] = useState(0)
  const abortRef = useRef<AbortController | null>(null)
  const resultadoRef = useRef<HTMLDivElement | null>(null)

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

  async function debatir() {
    setTurnos([])
    setModeracion(null)
    setJson("")
    setError(null)
    setSegundos(0)
    setBusy(true)
    const ac = new AbortController()
    abortRef.current = ac
    setTimeout(
      () =>
        resultadoRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        }),
      50
    )
    try {
      if (modo === "servidor") await enServidor(ac.signal)
      else await enNavegador(ac.signal)
    } catch (e) {
      if ((e as Error).name === "AbortError") return
      setError({
        parte: e instanceof ErrorStream ? NOMBRE[e.proveedor] : undefined,
        mensaje: (e as Error).message,
      })
    } finally {
      setBusy(false)
      setModerando(false)
      abortRef.current = null
    }
  }

  // Modo servidor: una sola petición a POST /api/debate.
  async function enServidor(signal: AbortSignal) {
    const res = await fetch("/api/debate", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pregunta, perfiles, rondas }),
    })
    const data = await res.json()
    setJson(JSON.stringify(data, null, 2))
    if (data.turnos) setTurnos(data.turnos)
    if (!res.ok) {
      setError({
        parte: data.error?.proveedor,
        mensaje: `${data.error?.mensaje ?? `HTTP ${res.status}`}${data.error?.tipo ? ` [${data.error.tipo}]` : ""}`,
        detalles: data.error?.detalles,
      })
      return
    }
    setModeracion(data.moderacion)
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
    const hechos: TurnoUI[] = []
    for (const { ronda, participante } of ordenTurnos(cfg.rondas, cfg.inicia)) {
      const turno: TurnoUI = {
        ronda,
        participante,
        perfil: cfg.perfiles[participante],
        texto: "",
        modelo: modelos[participante],
        enCurso: true,
      }
      hechos.push(turno)
      const msgs = mensajesParaTurno(
        cfg.pregunta,
        hechos.slice(0, -1),
        participante
      )
      for await (const trozo of streamReply(participante, msgs, signal, {
        perfil: turno.perfil,
      })) {
        turno.texto += trozo
        setTurnos(hechos.map((t) => ({ ...t })))
      }
      turno.texto = turno.texto.trim()
      turno.enCurso = false
      setTurnos(hechos.map((t) => ({ ...t })))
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

  const hayResultado =
    busy || turnos.length > 0 || moderacion !== null || error !== null

  return (
    <div className="flex flex-col gap-12">
      {/* --- Configuración ------------------------------------------------ */}
      <section className={`${panel} flex flex-col gap-8 p-5 sm:p-8`}>
        <div className="flex flex-col gap-3">
          <label htmlFor="pregunta" className={etiqueta}>
            La cuestión
          </label>
          <textarea
            id="pregunta"
            rows={2}
            maxLength={500}
            className="w-full resize-none border-b border-cereza bg-transparent pb-2 font-serif text-2xl leading-snug text-crema italic placeholder:text-crema/30 focus:border-granate focus:outline-none sm:text-3xl"
            placeholder="Escribe una pregunta para debatir…"
            value={pregunta}
            onChange={(e) => setPregunta(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {SUGERENCIAS.filter((s) => s !== pregunta).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPregunta(s)}
                className="rounded-full border border-cereza/70 px-3 py-1 text-xs text-crema/60 transition hover:border-granate hover:bg-cereza/40 hover:text-crema"
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          {(["openai", "mistral"] as const).map((p) => (
            <fieldset key={p} className="flex flex-col gap-3">
              <legend className="mb-3 flex w-full items-center gap-3">
                <span
                  className={`grid size-9 place-items-center rounded-full font-serif text-lg font-semibold ${ESTILO[p].avatar}`}
                >
                  {ESTILO[p].inicial}
                </span>
                <span className="flex flex-col">
                  <span className="font-serif text-xl">{NOMBRE[p]}</span>
                  <span className="font-mono text-[0.65rem] text-crema/40">
                    {modelos[p]}
                  </span>
                </span>
              </legend>
              <div className="flex flex-wrap gap-2">
                {Object.values(PERFILES).map((pf) => {
                  const activo = perfiles[p] === pf.id
                  return (
                    <button
                      key={pf.id}
                      type="button"
                      title={pf.descripcion}
                      aria-pressed={activo}
                      onClick={() =>
                        setPerfiles((s) => ({ ...s, [p]: pf.id as PerfilId }))
                      }
                      className={`rounded-full border px-3 py-1.5 text-xs transition ${
                        activo
                          ? "border-granate bg-granate text-crema shadow-[0_0_20px_-4px_#ad2831]"
                          : "border-cereza/70 text-crema/60 hover:border-granate/70 hover:text-crema"
                      }`}
                    >
                      {pf.nombre}
                    </button>
                  )
                })}
              </div>
              <p className="min-h-10 font-serif text-base text-rosa/80 italic">
                {PERFILES[perfiles[p]].descripcion}
              </p>
            </fieldset>
          ))}
        </div>

        <div className="flex flex-col gap-6 border-t border-cereza/50 pt-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap gap-6">
            <Segmentado
              titulo="Rondas"
              valor={String(rondas)}
              opciones={Array.from(
                { length: RONDAS.max - RONDAS.min + 1 },
                (_, i) => {
                  const n = RONDAS.min + i
                  return { valor: String(n), texto: ROMANO[n] }
                }
              )}
              onChange={(v) => setRondas(Number(v))}
            />
            <Segmentado
              titulo="Ejecución"
              valor={modo}
              opciones={[
                { valor: "servidor", texto: "Servidor" },
                { valor: "navegador", texto: "Navegador → Ollama" },
              ]}
              onChange={(v) => setModo(v as Modo)}
            />
          </div>

          <div className="flex gap-2">
            {busy && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="rounded-full border border-cereza px-5 py-3 text-sm text-crema/70 transition hover:border-granate hover:text-crema"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              onClick={debatir}
              disabled={busy || !pregunta.trim()}
              className="group rounded-full bg-gradient-to-r from-vino to-granate px-7 py-3 font-serif text-xl text-crema italic shadow-[0_10px_40px_-10px_#ad2831] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? "Debatiendo…" : "Abrir el debate"}
              <span className="ml-2 inline-block transition group-hover:translate-x-1">
                →
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* --- Resultado ---------------------------------------------------- */}
      {hayResultado && (
        <section ref={resultadoRef} className="flex scroll-mt-8 flex-col gap-8">
          <div className="text-center">
            <p className={etiqueta}>Sesión</p>
            <h2 className="mx-auto mt-2 max-w-2xl font-serif text-3xl leading-tight text-balance italic sm:text-4xl">
              «{pregunta.trim()}»
            </h2>
          </div>

          {busy && modo === "servidor" && turnos.length === 0 && (
            <Espera
              texto="Las voces están deliberando"
              detalle={`El servidor genera las ${rondas * 2} intervenciones y la síntesis de DeepSeek · ${segundos} s`}
            />
          )}

          {turnos.length > 0 && (
            <ol className="flex flex-col gap-5">
              {turnos.map((t, i) => (
                <li key={i} className="aparecer flex flex-col gap-5">
                  {(i === 0 || turnos[i - 1].ronda !== t.ronda) && (
                    <div className="flex items-center gap-4 text-rosa/60">
                      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-cereza" />
                      <span className="font-serif text-sm tracking-[0.3em] uppercase">
                        Ronda {ROMANO[t.ronda]}
                      </span>
                      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-cereza" />
                    </div>
                  )}
                  <Intervencion turno={t} />
                </li>
              ))}
            </ol>
          )}

          {moderando && !moderacion && !error && (
            <Espera
              texto="La moderadora está redactando su síntesis"
              detalle={`DeepSeek (${modelos.ollama}) en tu ordenador · ${segundos} s`}
            />
          )}

          {error && (
            <div className="aparecer rounded-2xl border border-granate/70 bg-vino/25 p-5">
              <p className={etiqueta}>Incidencia</p>
              <p className="mt-1 font-serif text-2xl">
                {error.parte
                  ? `Ha fallado ${error.parte}`
                  : "No se pudo debatir"}
              </p>
              <p className="mt-2 text-sm whitespace-pre-wrap text-crema/80">
                {error.mensaje}
              </p>
              {error.detalles?.length ? (
                <ul className="mt-2 list-disc pl-5 text-sm text-crema/70">
                  {error.detalles.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}

          {moderacion && (
            <Veredicto moderacion={moderacion} modelo={modelos.ollama} />
          )}

          {json && (
            <details className="group rounded-2xl border border-cereza/50 px-5 py-3 text-crema/60">
              <summary className="cursor-pointer text-xs tracking-[0.25em] uppercase marker:text-granate">
                Respuesta JSON de /api/debate
              </summary>
              <pre className="mt-3 max-h-96 overflow-auto font-mono text-[0.7rem] leading-relaxed whitespace-pre-wrap text-crema/70">
                {json}
              </pre>
            </details>
          )}
        </section>
      )}
    </div>
  )
}

function Intervencion({ turno: t }: { turno: TurnoUI }) {
  const e = ESTILO[t.participante]
  return (
    <article className={`flex flex-col gap-3 sm:flex-row ${e.lado}`}>
      <span
        className={`grid size-11 shrink-0 place-items-center rounded-full font-serif text-xl font-semibold shadow-lg ${e.avatar}`}
        aria-hidden
      >
        {e.inicial}
      </span>
      <div
        className={`flex-1 rounded-3xl border p-5 shadow-[0_20px_50px_-25px_rgba(0,0,0,0.9)] ${e.burbuja}`}
      >
        <p className={`flex flex-wrap items-baseline gap-x-2 ${e.cabecera}`}>
          <span className="font-serif text-xl">{NOMBRE[t.participante]}</span>
          <span className="text-[0.65rem] tracking-[0.2em] text-rosa uppercase">
            {PERFILES[t.perfil].nombre}
          </span>
        </p>
        <p className="mt-2 text-[0.95rem] leading-relaxed whitespace-pre-wrap text-crema/90">
          {t.texto}
          {t.enCurso && (
            <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-granate align-middle" />
          )}
        </p>
      </div>
    </article>
  )
}

function Veredicto({
  moderacion: m,
  modelo,
}: {
  moderacion: Moderacion
  modelo: string
}) {
  return (
    <article className="aparecer relative overflow-hidden rounded-3xl bg-crema p-6 text-caoba shadow-[0_40px_100px_-30px_rgba(173,40,49,0.6)] sm:p-10">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-caoba via-vino to-granate"
      />
      <header className="flex flex-col items-center gap-2 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-caoba font-serif text-xl text-crema">
          D
        </span>
        <p className="text-[0.65rem] tracking-[0.35em] text-vino uppercase">
          Síntesis de la moderadora
        </p>
        <h3 className="font-serif text-4xl font-medium">Veredicto</h3>
        <p className="font-mono text-[0.65rem] text-caoba/50">
          DeepSeek · {modelo} · Ollama
        </p>
      </header>

      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <Lista titulo="Acuerdos" simbolo="∴" items={m.acuerdos} />
        <Lista titulo="Desacuerdos" simbolo="≠" items={m.desacuerdos} />
      </div>

      <blockquote className="mt-10 border-t border-caoba/15 pt-8 text-center">
        <p className="text-[0.65rem] tracking-[0.35em] text-vino uppercase">
          Cuestión abierta
        </p>
        <p className="mx-auto mt-3 max-w-2xl font-serif text-2xl leading-snug text-balance text-cereza italic sm:text-3xl">
          «{m.cuestion_abierta}»
        </p>
      </blockquote>
    </article>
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
    <div>
      <h4 className="flex items-center gap-2 border-b border-caoba/15 pb-2 font-serif text-2xl">
        <span className="text-granate">{simbolo}</span> {titulo}
      </h4>
      <ul className="mt-3 flex flex-col gap-3">
        {items.length ? (
          items.map((it, i) => (
            <li key={i} className="flex gap-3 text-sm leading-relaxed">
              <span className="font-serif text-lg leading-none text-granate">
                {ROMANO[i + 1] || i + 1}
              </span>
              <span>{it}</span>
            </li>
          ))
        ) : (
          <li className="text-sm text-caoba/50 italic">Ninguno señalado.</li>
        )}
      </ul>
    </div>
  )
}

function Espera({ texto, detalle }: { texto: string; detalle: string }) {
  return (
    <div className="aparecer flex flex-col items-center gap-3 py-6 text-center">
      <div className="flex gap-2" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-2.5 animate-bounce rounded-full bg-granate"
            style={{ animationDelay: `${i * 150}ms` }}
          />
        ))}
      </div>
      <p className="font-serif text-2xl italic">{texto}</p>
      <p className="text-xs text-crema/50">{detalle}</p>
    </div>
  )
}

function Segmentado({
  titulo,
  valor,
  opciones,
  onChange,
}: {
  titulo: string
  valor: string
  opciones: { valor: string; texto: string }[]
  onChange: (v: string) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className={etiqueta}>{titulo}</span>
      <div className="flex flex-wrap rounded-3xl border border-cereza/70 bg-caoba/60 p-1">
        {opciones.map((o) => (
          <button
            key={o.valor}
            type="button"
            aria-pressed={valor === o.valor}
            onClick={() => onChange(o.valor)}
            className={`rounded-full px-4 py-1.5 text-sm transition ${
              valor === o.valor
                ? "bg-cereza text-crema"
                : "text-crema/50 hover:text-crema"
            }`}
          >
            {o.texto}
          </button>
        ))}
      </div>
    </div>
  )
}
