// Voz de los participantes en el NAVEGADOR.
// Pide el audio a /api/voz (OpenAI TTS desde el servidor), lo reproduce y mide
// su volumen para que los ojos de BoopFace se muevan al hablar. Si la API de
// voz falla, usa la síntesis de voz del navegador como plan B.

import type { PerfilId } from "./perfiles"

export type QuienVoz = "openai" | "mistral" | "moderadora"

/** Volumen actual (0–1) que lee el avatar en cada fotograma. */
export interface NivelVoz {
  actual: number
}

const cache = new Map<string, string>() // clave → URL del blob de audio
let ctx: AudioContext | null = null

export async function hablar({
  texto,
  quien,
  perfil,
  signal,
  nivel,
}: {
  texto: string
  quien: QuienVoz
  perfil?: PerfilId
  signal: AbortSignal
  nivel?: NivelVoz
}): Promise<"openai" | "navegador"> {
  const clave = `${quien}|${perfil ?? ""}|${texto}`
  let url = cache.get(clave)
  if (!url) {
    try {
      const res = await fetch("/api/voz", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto, quien, perfil }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      url = URL.createObjectURL(await res.blob())
      cache.set(clave, url)
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e
      await hablarConNavegador(texto, quien, signal)
      return "navegador"
    }
  }
  await reproducir(url, signal, nivel)
  return "openai"
}

function reproducir(url: string, signal: AbortSignal, nivel?: NivelVoz) {
  return new Promise<void>((resolve, reject) => {
    const audio = new Audio(url)
    let raf = 0
    let analizador: AnalyserNode | null = null
    try {
      ctx ??= new AudioContext()
      void ctx.resume()
      const fuente = ctx.createMediaElementSource(audio)
      analizador = ctx.createAnalyser()
      analizador.fftSize = 512
      fuente.connect(analizador)
      analizador.connect(ctx.destination)
    } catch {
      analizador = null // sin Web Audio: suena igual, los ojos llevan su ritmo
    }
    const datos = new Uint8Array(analizador?.fftSize ?? 0)
    const medir = () => {
      if (analizador && nivel) {
        analizador.getByteTimeDomainData(datos)
        let suma = 0
        for (const v of datos) suma += ((v - 128) / 128) ** 2
        const rms = Math.sqrt(suma / datos.length)
        nivel.actual = Math.min(1, rms * 4)
      }
      raf = requestAnimationFrame(medir)
    }
    const terminar = () => {
      cancelAnimationFrame(raf)
      if (nivel) nivel.actual = 0
      signal.removeEventListener("abort", alAbortar)
    }
    const alAbortar = () => {
      audio.pause()
      terminar()
      resolve()
    }
    signal.addEventListener("abort", alAbortar, { once: true })
    audio.onended = () => {
      terminar()
      resolve()
    }
    audio.onerror = () => {
      terminar()
      reject(new Error("No se pudo reproducir el audio."))
    }
    audio
      .play()
      .then(() => medir())
      .catch((e) => {
        terminar()
        reject(e)
      })
  })
}

/** Plan B: voz del sistema operativo (Web Speech API), en español. */
function hablarConNavegador(
  texto: string,
  quien: QuienVoz,
  signal: AbortSignal
) {
  return new Promise<void>((resolve) => {
    if (typeof speechSynthesis === "undefined") return resolve()
    const u = new SpeechSynthesisUtterance(texto)
    u.lang = "es-ES"
    const voces = speechSynthesis
      .getVoices()
      .filter((v) => v.lang.startsWith("es"))
    const indice = { openai: 0, mistral: 1, moderadora: 2 }[quien]
    if (voces.length) u.voice = voces[indice % voces.length]
    u.pitch = quien === "mistral" ? 0.9 : quien === "moderadora" ? 1.05 : 1
    u.onend = () => resolve()
    u.onerror = () => resolve()
    signal.addEventListener(
      "abort",
      () => {
        speechSynthesis.cancel()
        resolve()
      },
      { once: true }
    )
    speechSynthesis.speak(u)
  })
}
