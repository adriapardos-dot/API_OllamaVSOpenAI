import { headers } from "next/headers"

import { AvatarIA } from "@/components/avatar-ia"
import { Debate } from "@/components/debate"
import { modelos } from "@/lib/debate/servidor"

// Los nombres de modelo se leen en el servidor y se pasan como props;
// las claves nunca salen de lib/debate/servidor.ts.
export const dynamic = "force-dynamic"

export default async function Page() {
  const m = modelos()
  // Si la página no se abre desde localhost (p. ej. en Vercel), el servidor no
  // puede llegar a tu Ollama: la tarjeta empieza en modo navegador.
  const host = (await headers()).get("host") ?? ""
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
  return (
    <div className="mesa dark grano relative min-h-svh overflow-x-clip bg-carbon text-ceniza selection:bg-salvia selection:text-carbon">
      {/* Fondo "vídeo en bucle": formas de la paleta muy desenfocadas que se
          desplazan despacio (se detienen con movimiento reducido), una retícula
          discreta y una viñeta que oscurece los bordes para llevar la mirada al
          centro, donde está la tarjeta del debate. */}
      <div aria-hidden className="fondo-vivo">
        <span className="mancha mancha-1" />
        <span className="mancha mancha-2" />
        <span className="mancha mancha-3" />
        <span className="mancha mancha-4" />
      </div>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle,rgba(202,210,197,0.07)_1px,transparent_1.5px)] [background-size:22px_22px]"
      />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_75%_65%_at_50%_42%,transparent_40%,rgba(20,30,34,0.75)_100%)]"
      />

      <main className="relative mx-auto flex max-w-4xl flex-col gap-10 px-4 py-10 sm:px-6 sm:py-14">
        <header className="flex flex-col items-center gap-4 text-center">
          <ul
            className="flex items-end gap-5 sm:gap-10"
            aria-label="Participantes del debate"
          >
            {(
              [
                ["openai", "OpenAI", "Participante", 56],
                ["moderadora", "DeepSeek", "Moderadora", 72],
                ["mistral", "Mistral", "Participante", 56],
              ] as const
            ).map(([q, nombre, rol, tam]) => (
              <li key={q} className="flex flex-col items-center gap-1">
                <AvatarIA quien={q} size={tam} />
                <span className="font-serif text-base">{nombre}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[0.6rem] tracking-wide uppercase ${
                    q === "moderadora"
                      ? "bg-ceniza/15 font-semibold text-ceniza"
                      : "text-ceniza/50"
                  }`}
                >
                  {rol}
                </span>
              </li>
            ))}
          </ul>
          <h1 className="font-serif text-3xl leading-none font-normal tracking-tight sm:text-5xl">
            Mesa de <span className="text-salvia">debate</span>
          </h1>
          <p className="max-w-lg text-sm leading-relaxed text-ceniza/60">
            OpenAI y Mistral debaten con la personalidad que elijas; cada avatar
            muestra la expresión que decide su modelo. DeepSeek modera desde tu
            ordenador.
          </p>
        </header>

        <Debate modelos={m} modoInicial={local ? "servidor" : "navegador"} />

        <footer className="text-center text-[0.7rem] tracking-[0.3em] text-ceniza/30 uppercase">
          {m.openai} · {m.mistral} · {m.ollama}
        </footer>
      </main>
    </div>
  )
}
