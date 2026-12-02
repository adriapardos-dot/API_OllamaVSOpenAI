import { manejarTurno } from "@/lib/debate/ruta-turno"

// POST /api/openai — una intervención de OpenAI en streaming (texto plano).
// La clave OPENAI_API_KEY solo existe en el servidor.
export async function POST(req: Request) {
  return manejarTurno("openai", req)
}
