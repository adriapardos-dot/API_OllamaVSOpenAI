import { defaultProviderId, providers } from "@/lib/ai/providers"
import { clavesConfiguradas, modelos } from "@/lib/debate/servidor"

// GET /api/health — estado de Ollama y de las APIs del debate (sin mostrar claves).
export async function GET() {
  const [ollama, deepseek] = await Promise.all([
    providers.ollama.health(),
    providers.deepseek.health(),
  ])
  const claves = clavesConfiguradas()
  const m = modelos()
  return Response.json({
    ok: ollama.ok && claves.openai && claves.mistral,
    debate: {
      openai: { configurado: claves.openai, modelo: m.openai },
      mistral: { configurado: claves.mistral, modelo: m.mistral },
      ollama: { ...ollama, modelo: m.ollama },
    },
    agentes: {
      defaultProvider: defaultProviderId(),
      deepseek: { ...deepseek, defaultModel: providers.deepseek.defaultModel },
    },
  })
}
