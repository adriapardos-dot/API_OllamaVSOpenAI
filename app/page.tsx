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
    <div className="mesa dark grano relative min-h-svh overflow-hidden bg-carbon text-ceniza selection:bg-salvia selection:text-carbon">
      {/* Fondo: retícula de puntos y formas definidas. El cristal necesita algo
          detrás para que se note el desenfoque y la refracción de sus bordes. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,rgba(202,210,197,0.09)_1px,transparent_1.5px)] [background-size:22px_22px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-48 left-1/2 h-[36rem] w-[60rem] -translate-x-1/2 rounded-full bg-abeto/30 blur-[140px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-[24rem] left-[4%] h-72 w-72 rounded-full bg-gradient-to-br from-salvia/55 to-abeto/20 blur-[30px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-[40rem] right-[6%] h-80 w-80 rounded-full bg-gradient-to-tr from-abeto/70 to-ceniza/20 blur-[35px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-[62rem] left-[18%] h-56 w-[28rem] rotate-12 rounded-full bg-gradient-to-r from-ceniza/25 to-salvia/30 blur-[40px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-[90rem] right-[12%] h-72 w-72 rounded-full bg-salvia/35 blur-[45px]"
      />

      <main className="relative mx-auto flex max-w-4xl flex-col gap-12 px-4 py-14 sm:px-6 sm:py-20">
        <header className="flex flex-col items-center gap-5 text-center">
          <div className="flex items-end gap-4 sm:gap-8" aria-hidden>
            <AvatarIA quien="openai" size={72} />
            <AvatarIA quien="moderadora" size={104} />
            <AvatarIA quien="mistral" size={72} />
          </div>
          <p className="text-[0.7rem] tracking-[0.4em] text-salvia uppercase">
            OpenAI · Mistral · DeepSeek
          </p>
          <h1 className="font-serif text-5xl leading-none font-normal tracking-tight sm:text-7xl">
            Mesa de <span className="text-salvia">debate</span>
          </h1>
          <div className="flex items-center gap-3 text-salvia/70">
            <span className="h-px w-12 bg-gradient-to-r from-transparent to-salvia" />
            <span className="font-serif text-lg italic">
              dos voces, una moderadora
            </span>
            <span className="h-px w-12 bg-gradient-to-l from-transparent to-salvia" />
          </div>
          <p className="max-w-xl text-sm leading-relaxed text-ceniza/60">
            Elige una pregunta y la personalidad de cada participante. OpenAI y
            Mistral la discuten por turnos y DeepSeek, en tu ordenador, resume
            acuerdos, desacuerdos y lo que queda abierto.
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
