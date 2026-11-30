# API de agentes IA (Ollama + DeepSeek)

API en Next.js con agentes IA que funcionan sobre:

- **Ollama** (local): por defecto con el modelo `deepseek-r1:8b`.
- **DeepSeek** (cloud, opcional): la API oficial `api.deepseek.com` (`deepseek-chat` / `deepseek-reasoner`).

Cada agente es un rol (prompt de sistema) con herramientas propias. Los agentes pueden delegar
trabajo en otros agentes, y hay un flujo de equipo planificador → ejecutor → revisor.

## Puesta en marcha

```bash
ollama pull deepseek-r1:8b        # si aún no lo tienes
cp .env.example .env.local        # opcional: ajustar modelo, DeepSeek API key, etc.
npm run dev                       # http://localhost:3000
```

En `http://localhost:3000` hay una página para probar los agentes desde el navegador.

## Endpoints

| Método | Ruta                   | Descripción                                    |
| ------ | ---------------------- | ---------------------------------------------- |
| GET    | `/api/health`          | Estado de Ollama y DeepSeek                    |
| GET    | `/api/models`          | Modelos disponibles por proveedor              |
| GET    | `/api/agents`          | Lista de agentes y sus herramientas            |
| POST   | `/api/agents/:id/chat` | Conversar con un agente                        |
| POST   | `/api/equipo`          | Flujo multiagente planificador → ejecutor → revisor |

### Body de `POST /api/agents/:id/chat` y `POST /api/equipo`

```jsonc
{
  "message": "¿Cuánto es 1234 * 5678 / 3?", // o "messages": [{ "role": "user", "content": "..." }, ...]
  "provider": "ollama",    // "ollama" (por defecto) | "deepseek"
  "model": "deepseek-r1:8b", // opcional, si no se usa el del .env
  "think": false,          // devolver el razonamiento por separado
  "max_tokens": 2048,      // tope por llamada al modelo (incluye razonamiento)
  "stream": false,         // true → Server-Sent Events
  "ejecutor": "asistente"  // solo /api/equipo: agente que resuelve la tarea
}
```

### Respuesta (sin stream)

```json
{
  "agent": "asistente",
  "provider": "ollama",
  "model": "deepseek-r1:8b",
  "reply": "El resultado de 1234 × 5678 / 3 es 2335550.6667",
  "thinking": "...",
  "steps": [
    { "agent": "asistente", "tool": "calculadora",
      "arguments": { "expresion": "(1234*5678)/3" }, "result": "2335550.6666666665" }
  ],
  "messages": [ ... historial completo, reutilizable en la siguiente petición ... ]
}
```

Si `reply` sale vacío, el campo `warning` explica el motivo (normalmente se agotó `max_tokens`).

### Streaming (`"stream": true`)

La respuesta es `text/event-stream` con estos eventos (cada `data:` es JSON):

| Evento        | Contenido                                                  |
| ------------- | ---------------------------------------------------------- |
| `start`       | Empieza un agente (`agent`, `provider`, `model`)            |
| `thinking`    | Trozo de razonamiento (`delta`)                            |
| `content`     | Trozo de respuesta (`delta`)                               |
| `tool_call`   | El agente llama a una herramienta (`call`)                 |
| `tool_result` | Resultado de la herramienta (`result`)                     |
| `done`        | Un agente terminó (incluye sub-agentes delegados)          |
| `end`         | Fin de la petición: resultado final completo               |
| `error`       | Error (`message`)                                          |

Cada evento lleva `agent`, para distinguir los sub-agentes del principal.

### Ejemplos

```bash
curl -X POST http://localhost:3000/api/agents/asistente/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "¿Qué día es hoy?"}'

curl -N -X POST http://localhost:3000/api/agents/orquestador/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Traduce al inglés: Los agentes colaboran entre sí", "stream": true}'

curl -X POST http://localhost:3000/api/equipo \
  -H "Content-Type: application/json" \
  -d '{"message": "Función en Python que diga si un número es primo", "ejecutor": "programador"}'
```

## Agentes

| id             | Rol                                                     | Herramientas                               |
| -------------- | ------------------------------------------------------- | ------------------------------------------ |
| `asistente`    | Propósito general                                       | calculadora, fecha_hora                    |
| `programador`  | Escribe, explica y depura código                        | —                                          |
| `traductor`    | Traducciones                                            | —                                          |
| `planificador` | Divide un objetivo en pasos                             | —                                          |
| `revisor`      | Revisa un borrador y entrega la versión final           | —                                          |
| `orquestador`  | Delega en los demás agentes y combina sus respuestas    | consultar_agente, calculadora, fecha_hora  |

Para añadir un agente, añade una entrada en [lib/ai/agents.ts](lib/ai/agents.ts). Las herramientas
están en [lib/ai/tools.ts](lib/ai/tools.ts).

## Notas sobre `deepseek-r1:8b`

- **Siempre razona** antes de responder, aunque `think` sea `false` (en ese caso el razonamiento
  no se devuelve como respuesta, pero sí cuenta tiempo y tokens). Por eso existe `max_tokens`.
- **No emite tool calls nativas** en Ollama. Para este modelo la API usa automáticamente el modo
  de herramientas "por prompt": el modelo escribe `<tool_call>{...}</tool_call>` (o un JSON
  equivalente) y el servidor lo ejecuta. Se controla con `TOOL_MODE` en `.env.local`.
- Con un modelo pequeño, la delegación y las herramientas funcionan pero no son 100 % fiables.
  Para algo más robusto usa un modelo mayor o `provider: "deepseek"`.

## Estructura

```
app/api/…                rutas HTTP
lib/ai/providers/        clientes de Ollama y DeepSeek (streaming)
lib/ai/runner.ts         bucle del agente (modelo ↔ herramientas)
lib/ai/agents.ts         definición de agentes
lib/ai/tools.ts          herramientas (calculadora segura, fecha/hora, delegación)
lib/ai/prompt-tools.ts   modo de herramientas por prompt
components/playground.tsx página de pruebas
```
