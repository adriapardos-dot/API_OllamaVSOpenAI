import { defaultProviderId, providers } from "@/lib/ai/providers"

// GET /api/health — estado de Ollama y DeepSeek.
export async function GET() {
  const [ollama, deepseek] = await Promise.all([
    providers.ollama.health(),
    providers.deepseek.health(),
  ])
  return Response.json({
    ok: ollama.ok || deepseek.ok,
    defaultProvider: defaultProviderId(),
    providers: {
      ollama: { ...ollama, defaultModel: providers.ollama.defaultModel },
      deepseek: { ...deepseek, defaultModel: providers.deepseek.defaultModel },
    },
  })
}
