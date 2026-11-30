/** Lee un ReadableStream de bytes y emite líneas completas de texto. */
export async function* readLines(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, "")
        buffer = buffer.slice(nl + 1)
        if (line.trim()) yield line
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) yield buffer
  } finally {
    reader.releaseLock()
  }
}

export async function errorText(res: Response): Promise<string> {
  const text = await res.text().catch(() => "")
  return `HTTP ${res.status}${text ? `: ${text.slice(0, 500)}` : ""}`
}
