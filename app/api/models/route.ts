import { providers } from "@/lib/ai/providers"

// GET /api/models — modelos disponibles en cada proveedor.
export async function GET() {
  const entries = await Promise.all(
    Object.values(providers).map(async (p) => {
      try {
        return [p.id, { models: await p.listModels(), default: p.defaultModel }]
      } catch (e) {
        return [
          p.id,
          { models: [], default: p.defaultModel, error: (e as Error).message },
        ]
      }
    })
  )
  return Response.json(Object.fromEntries(entries))
}
