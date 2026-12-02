"use client"

// Avatar animado de cada IA con BoopFace (https://boopface.com, licencia MIT).
// Es un Web Component: se registra solo en el navegador.

import type { BoopFace, BoopFaceAction } from "boopface"
import { useEffect, useRef } from "react"

import type { PerfilId } from "@/lib/debate/perfiles"
import type { NivelVoz } from "@/lib/debate/voz"

export type QuienIA = "openai" | "mistral" | "moderadora"
export type EstadoAvatar =
  "reposo" | "hablando" | "pensando" | "exito" | "error"

/**
 * Identidad de cada avatar. Estilo común (metal mate, vista plana, misma
 * paleta) pero cada uno se distingue por acabado, forma de la cabeza, ojos y
 * antena:
 *  - OpenAI: salvia claro, cabeza muy redonda, ojos redondos, con antena.
 *  - Mistral: teal, cabeza cuadrada, ojos de corte recto, sin antena.
 *  - DeepSeek (moderadora): grafito, cabeza intermedia, ojos redondos, antena.
 */
export const ASPECTO: Record<
  QuienIA,
  {
    skin: string
    brillo: string
    nombre: string
    redondez: number
    ojos?: "sharp"
    antena: boolean
  }
> = {
  openai: {
    skin: "920", // Metal · Sage
    brillo: "rgba(132,169,140,0.3)",
    nombre: "OpenAI",
    redondez: 95,
    antena: true,
  },
  mistral: {
    skin: "915", // Metal · Teal
    brillo: "rgba(95,168,160,0.4)",
    nombre: "Mistral",
    redondez: 12,
    ojos: "sharp",
    antena: false,
  },
  moderadora: {
    skin: "930", // Metal · Graphite
    brillo: "rgba(202,210,197,0.25)",
    nombre: "DeepSeek",
    redondez: 55,
    antena: true,
  },
}

/** Animación de BoopFace que representa cada personalidad (vista previa). */
export const GESTO_PERFIL: Record<
  PerfilId,
  { accion: BoopFaceAction; texto: string }
> = {
  analitica: { accion: "inspect", texto: "examina con lupa" },
  esceptica: { accion: "wary", texto: "mira con desconfianza" },
  pragmatica: { accion: "affirm", texto: "asiente, manos a la obra" },
  creativa: { accion: "bounce", texto: "da saltitos de ideas" },
  empatica: { accion: "love", texto: "pone ojos de corazón" },
  estratega: { accion: "ponder", texto: "medita a largo plazo" },
  pedagogica: { accion: "wink", texto: "guiña un ojo, cercana" },
  conciliadora: { accion: "bow", texto: "hace una reverencia" },
}

// Se sirve desde public/ (lo copia scripts/copiar-boopface.mjs al instalar) y se
// carga sin pasar por el empaquetador: Turbopack no resuelve sus import() de skins.
const BOOPFACE_URL = "/vendor/boopface/boopface.js"
let carga: Promise<unknown> | null = null
const cargarBoopFace = () =>
  (carga ??= import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ BOOPFACE_URL
  ))

export function AvatarIA({
  quien,
  size = 48,
  estado = "reposo",
  gesto,
  gestoClave,
  nivel,
  className = "",
}: {
  quien: QuienIA
  size?: number
  estado?: EstadoAvatar
  /** Expresión a reproducir con avatar.play() cuando está en reposo. */
  gesto?: BoopFaceAction
  /** Cambiarla vuelve a reproducir el gesto (p. ej. al volver a un turno). */
  gestoClave?: string | number
  /** Volumen de la voz mientras habla: mueve los ojos con el audio real. */
  nivel?: NivelVoz
  className?: string
}) {
  const ref = useRef<HTMLElement | null>(null)
  const a = ASPECTO[quien]

  // Forma de la cabeza (identidad del avatar).
  useEffect(() => {
    let cancelado = false
    cargarBoopFace()
      .then(() => customElements.whenDefined("boop-face"))
      .then(() => {
        const el = ref.current as BoopFace | null
        if (!cancelado && el) el.setHeadRoundness(a.redondez)
      })
      .catch(() => {})
    return () => {
      cancelado = true
    }
  }, [a.redondez, size])

  useEffect(() => {
    let cancelado = false
    cargarBoopFace()
      .then(() => customElements.whenDefined("boop-face"))
      .then(() => {
        const el = ref.current as BoopFace | null
        if (cancelado || !el) return
        el.stopWaiting()
        if (estado === "hablando") void el.startSpeaking()
        else if (estado === "pensando")
          void el.startWaiting({ variant: "bloom" })
        else if (estado === "exito") void el.play("success")
        else if (estado === "error") void el.play("failure")
        else if (gesto) {
          el.reset()
          void el.play(gesto)
        } else el.reset()
      })
      .catch(() => {})
    return () => {
      cancelado = true
    }
  }, [estado, gesto, gestoClave])

  // Mientras habla con voz, los ojos siguen el volumen del audio.
  useEffect(() => {
    if (estado !== "hablando" || !nivel) return
    let raf = 0
    const bucle = () => {
      const el = ref.current as BoopFace | null
      el?.setVoiceLevel?.(nivel.actual)
      raf = requestAnimationFrame(bucle)
    }
    raf = requestAnimationFrame(bucle)
    return () => cancelAnimationFrame(raf)
  }, [estado, nivel])

  return (
    <span
      className={`inline-grid shrink-0 place-items-center ${className}`}
      style={{
        width: size,
        height: size,
        filter: `drop-shadow(0 4px 12px ${a.brillo})`,
      }}
      role="img"
      aria-label={`Avatar de ${a.nombre}`}
    >
      <boop-face
        ref={ref}
        size={String(size)}
        skin={a.skin}
        eye-style={a.ojos}
        antenna={a.antena ? undefined : "false"}
        auto-sleep="0"
        motion="auto"
      />
    </span>
  )
}
