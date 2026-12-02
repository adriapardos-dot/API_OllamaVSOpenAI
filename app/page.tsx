import { Debate } from "@/components/debate"
import { modelos } from "@/lib/debate/servidor"

// Los nombres de modelo se leen en el servidor y se pasan como props;
// las claves nunca salen de lib/debate/servidor.ts.
export const dynamic = "force-dynamic"

export default function Page() {
  const m = modelos()
  return (
    <div className="grano relative min-h-svh overflow-hidden bg-caoba text-crema selection:bg-granate selection:text-crema">
      {/* Resplandores de fondo */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-48 left-1/2 h-[36rem] w-[60rem] -translate-x-1/2 rounded-full bg-vino/40 blur-[140px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-[60%] -right-40 h-[28rem] w-[28rem] rounded-full bg-cereza/40 blur-[120px]"
      />

      <main className="relative mx-auto flex max-w-4xl flex-col gap-12 px-4 py-14 sm:px-6 sm:py-20">
        <header className="flex flex-col items-center gap-5 text-center">
          <p className="text-[0.7rem] tracking-[0.4em] text-rosa uppercase">
            OpenAI · Mistral · DeepSeek
          </p>
          <h1 className="font-serif text-5xl leading-[0.9] font-medium sm:text-8xl">
            Mesa de <em className="text-granate">debate</em>
          </h1>
          <div className="flex items-center gap-3 text-rosa/70">
            <span className="h-px w-12 bg-gradient-to-r from-transparent to-granate" />
            <span className="font-serif text-lg italic">
              dos voces, una moderadora
            </span>
            <span className="h-px w-12 bg-gradient-to-l from-transparent to-granate" />
          </div>
          <p className="max-w-xl text-sm leading-relaxed text-crema/60">
            Elige una pregunta y la personalidad de cada participante. OpenAI y
            Mistral la discuten por turnos y DeepSeek, en tu ordenador, resume
            acuerdos, desacuerdos y lo que queda abierto.
          </p>
        </header>

        <Debate modelos={m} />

        <footer className="text-center text-[0.7rem] tracking-[0.3em] text-crema/30 uppercase">
          {m.openai} · {m.mistral} · {m.ollama}
        </footer>
      </main>
    </div>
  )
}
