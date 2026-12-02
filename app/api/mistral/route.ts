import { manejarTurno } from "@/lib/debate/ruta-turno"

// POST /api/mistral — una intervención de Mistral en streaming (texto plano).
// La clave MISTRAL_API_KEY solo existe en el servidor.
export async function POST(req: Request) {
  return manejarTurno("mistral", req)
}
