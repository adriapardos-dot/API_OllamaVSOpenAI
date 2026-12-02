import Link from "next/link"

import { Playground } from "@/components/playground"
import { agents } from "@/lib/ai/agents"

const endpoints = [
  ["GET", "/api/health", "Estado de Ollama y DeepSeek"],
  ["GET", "/api/models", "Modelos disponibles por proveedor"],
  ["GET", "/api/agents", "Lista de agentes"],
  ["POST", "/api/agents/:id/chat", "Conversar con un agente (stream opcional)"],
  ["POST", "/api/equipo", "Planificador → ejecutor → revisor"],
]

export default function AgentesPage() {
  const agentList = Object.values(agents).map(({ id, name, description }) => ({
    id,
    name,
    description,
  }))

  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col gap-8 px-4 py-10 text-sm text-neutral-900 sm:px-6 dark:text-neutral-100">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">API de agentes IA</h1>
        <Link className="text-sky-700 underline dark:text-sky-400" href="/">
          ← Volver a la mesa de debate
        </Link>
        <p className="text-neutral-600 dark:text-neutral-400">
          Agentes sobre Ollama (local, <code>deepseek-r1:8b</code>) y la API
          cloud de DeepSeek.
        </p>
      </header>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Endpoints</h2>
        <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-left">
            <tbody>
              {endpoints.map(([method, path, desc]) => (
                <tr
                  key={path}
                  className="border-b border-neutral-200 last:border-0 dark:border-neutral-800"
                >
                  <td className="px-3 py-2 font-mono text-xs font-semibold">
                    {method}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{path}</td>
                  <td className="px-3 py-2 text-neutral-600 dark:text-neutral-400">
                    {desc}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Playground agents={agentList} />
    </main>
  )
}
