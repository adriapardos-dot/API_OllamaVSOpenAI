import { agents } from "@/lib/ai/agents"

// GET /api/agents — lista de agentes disponibles.
export async function GET() {
  return Response.json(
    Object.values(agents).map(({ id, name, description, tools }) => ({
      id,
      name,
      description,
      tools,
      endpoint: `/api/agents/${id}/chat`,
    }))
  )
}
