"use client"

import { useRef, useState } from "react"

interface AgentInfo {
  id: string
  name: string
  description: string
}

interface LogItem {
  kind: "tool" | "agent"
  text: string
}

const field =
  "rounded-md border border-neutral-300 bg-white px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-900"

export function Playground({ agents }: { agents: AgentInfo[] }) {
  const [target, setTarget] = useState("asistente")
  const [provider, setProvider] = useState("ollama")
  const [think, setThink] = useState(false)
  const [message, setMessage] = useState("¿Cuánto es 1234 * 5678 / 3?")
  const [reply, setReply] = useState("")
  const [thinking, setThinking] = useState("")
  const [log, setLog] = useState<LogItem[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  async function send() {
    setReply("")
    setThinking("")
    setLog([])
    setError("")
    setBusy(true)
    const ac = new AbortController()
    abortRef.current = ac
    const url =
      target === "equipo" ? "/api/equipo" : `/api/agents/${target}/chat`

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, provider, think, stream: true }),
        signal: ac.signal,
      })
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ""
      let current = ""
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += value
        let idx: number
        while ((idx = buffer.indexOf("\n\n")) >= 0) {
          const raw = buffer.slice(0, idx)
          buffer = buffer.slice(idx + 2)
          const event = /^event: (.*)$/m.exec(raw)?.[1]
          const data = /^data: (.*)$/m.exec(raw)?.[1]
          if (!event || !data) continue
          const e = JSON.parse(data)
          if (event === "start") {
            current = e.agent
            setReply("")
            setLog((l) => [
              ...l,
              { kind: "agent", text: `▶ ${e.agent} (${e.model})` },
            ])
          } else if (event === "content") {
            if (e.agent !== current) {
              current = e.agent
              setReply("")
            }
            setReply((r) => r + e.delta)
          } else if (event === "thinking") {
            setThinking((t) => t + e.delta)
          } else if (event === "tool_call") {
            setLog((l) => [
              ...l,
              {
                kind: "tool",
                text: `🔧 ${e.agent} → ${e.call.name}(${JSON.stringify(e.call.arguments)})`,
              },
            ])
          } else if (event === "tool_result") {
            setReply("")
            setLog((l) => [
              ...l,
              { kind: "tool", text: `   ↳ ${e.result.slice(0, 300)}` },
            ])
          } else if (event === "end") {
            setReply(e.reply)
          } else if (event === "error") {
            setError(e.message)
          }
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message)
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">Probar</h2>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={field}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id} title={a.description}>
              {a.name}
            </option>
          ))}
          <option value="equipo">
            Equipo (planificador → ejecutor → revisor)
          </option>
        </select>
        <select
          className={field}
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
        >
          <option value="ollama">Ollama (local)</option>
          <option value="deepseek">DeepSeek (cloud)</option>
        </select>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={think}
            onChange={(e) => setThink(e.target.checked)}
          />
          Razonamiento
        </label>
      </div>
      <textarea
        className={`${field} min-h-24 w-full`}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <div className="flex gap-2">
        <button
          className="rounded-md bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          onClick={send}
          disabled={busy || !message.trim()}
        >
          {busy ? "Generando…" : "Enviar"}
        </button>
        {busy && (
          <button
            className="rounded-md border border-neutral-300 px-4 py-2 dark:border-neutral-700"
            onClick={() => abortRef.current?.abort()}
          >
            Cancelar
          </button>
        )}
      </div>

      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
      {log.length > 0 && (
        <pre className="overflow-x-auto rounded-md bg-neutral-100 p-3 font-mono text-xs whitespace-pre-wrap dark:bg-neutral-900">
          {log.map((l) => l.text).join("\n")}
        </pre>
      )}
      {thinking && (
        <details className="rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
          <summary className="cursor-pointer text-neutral-500">
            Razonamiento
          </summary>
          <p className="mt-2 whitespace-pre-wrap text-neutral-500">
            {thinking}
          </p>
        </details>
      )}
      {reply && (
        <div className="rounded-md border border-neutral-200 p-3 whitespace-pre-wrap dark:border-neutral-800">
          {reply}
        </div>
      )}
    </section>
  )
}
