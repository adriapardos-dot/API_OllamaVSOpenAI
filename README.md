# Mesa de debate IA: OpenAI × Mistral, moderado por DeepSeek (Ollama)

Dos modelos reales debaten con la personalidad que elijas y una tercera IA, en local, modera:

| Papel          | Proveedor           | Modelo (configurable)  | Dónde se ejecuta       |
| -------------- | ------------------- | ---------------------- | ---------------------- |
| Participante 1 | API de OpenAI       | `gpt-4.1-mini`         | Servidor (con API key) |
| Participante 2 | API de Mistral      | `mistral-small-latest` | Servidor (con API key) |
| Moderadora     | DeepSeek con Ollama | `deepseek-r1:8b`       | Tu ordenador           |

## Puesta en marcha

```bash
ollama pull deepseek-r1:8b        # modelo de la moderadora
cp .env.example .env.local        # y rellena OPENAI_API_KEY y MISTRAL_API_KEY
npm install
npm run dev                       # http://localhost:3000
```

Las claves solo se leen en [lib/debate/servidor.ts](lib/debate/servidor.ts), que importa `server-only`
(el build falla si un componente de cliente lo importa). No llevan el prefijo `NEXT_PUBLIC_`, así que
Next.js nunca las incluye en el JavaScript del navegador. `.env.local` está en `.gitignore`. En Vercel
se configuran en _Project → Settings → Environment Variables_.

## `POST /api/debate`

```jsonc
{
  "pregunta": "¿Debería prohibirse el móvil en los institutos?",
  "perfiles": { "openai": "optimista", "mistral": "esceptico" },
  "rondas": 2, // opcional, 1-3 (cada ronda = una intervención de cada uno)
  "inicia": "openai", // opcional
}
```

Perfiles: `optimista`, `esceptico`, `pragmatico`, `etico`, `provocador` (`GET /api/debate` los lista).

Lo que hace el servidor, en orden:

1. **Valida** la configuración ([lib/debate/perfiles.ts](lib/debate/perfiles.ts) → `validarConfig`).
   Pregunta vacía, perfil o participante desconocido → `400` **sin contactar con ningún modelo**.
2. **Comprueba Ollama** (`GET /api/tags`, 3 s). Si no responde o falta el modelo → `503` antes de
   gastar llamadas a OpenAI y Mistral.
3. **Debate**: alterna OpenAI y Mistral. Cada uno recibe su prompt de sistema con el perfil y el
   historial: sus turnos como `assistant` y los del otro como `user`, así responde a la última
   intervención del oponente.
4. **Moderación**: envía la transcripción a DeepSeek por Ollama con salida estructurada (`format` =
   JSON Schema) y obtiene acuerdos, desacuerdos y una cuestión abierta.

### Respuesta correcta (`200`)

```jsonc
{
  "ok": true,
  "id": "c0319593",
  "pregunta": "...",
  "perfiles": {
    "openai": { "id": "optimista", "nombre": "Optimista tecnológico" },
    "mistral": { "id": "esceptico", "nombre": "Escéptico crítico" },
  },
  "turnos": [
    {
      "orden": 1,
      "ronda": 1,
      "participante": "openai",
      "proveedor": "OpenAI",
      "modelo": "gpt-4.1-mini",
      "perfil": "optimista",
      "perfil_nombre": "Optimista tecnológico",
      "texto": "...",
      "duracion_ms": 3255,
    },
    { "orden": 2, "ronda": 1, "participante": "mistral", "...": "..." },
  ],
  "moderacion": {
    "participante": "moderadora",
    "proveedor": "DeepSeek (Ollama)",
    "modelo": "deepseek-r1:8b",
    "acuerdos": ["..."],
    "desacuerdos": ["..."],
    "cuestion_abierta": "...",
    "duracion_ms": 41000,
  },
  "duracion_ms": 52000,
}
```

### Errores controlados

Siempre JSON con `ok: false` y un objeto `error` que dice **qué parte** ha fallado:

```json
{
  "ok": false,
  "id": "fe26367f",
  "error": {
    "fase": "moderacion",
    "parte": "ollama",
    "proveedor": "DeepSeek (Ollama)",
    "tipo": "no_disponible",
    "mensaje": "Ollama no está disponible en http://localhost:11434. Arráncalo con \"ollama serve\" (o abre la app de Ollama)."
  },
  "turnos": []
}
```

| `tipo`                                          | HTTP | Cuándo                                                          |
| ----------------------------------------------- | ---- | --------------------------------------------------------------- |
| `entrada_invalida`                              | 400  | Pregunta vacía, perfil desconocido, JSON mal formado…           |
| `configuracion`                                 | 500  | Falta `OPENAI_API_KEY` o `MISTRAL_API_KEY` en el servidor       |
| `no_disponible`                                 | 503  | No se puede conectar (Ollama apagado, sin red…)                 |
| `modelo_no_encontrado`                          | 503  | Ollama no tiene `deepseek-r1:8b` (`ollama pull deepseek-r1:8b`) |
| `timeout`                                       | 504  | Se agota `PROVIDER_TIMEOUT_MS` (60 s) u `OLLAMA_TIMEOUT_MS`     |
| `autenticacion`                                 | 502  | El proveedor devuelve 401/403 (clave incorrecta)                |
| `limite`                                        | 502  | El proveedor devuelve 429 (cuota o límite de peticiones)        |
| `http`, `respuesta_vacia`, `respuesta_invalida` | 502  | Otros errores del proveedor o respuesta inservible              |

Si el fallo ocurre a mitad del debate, `turnos` incluye las intervenciones que sí se generaron. Los
mensajes de error pasan por `ocultarSecretos()`, que elimina cualquier clave.

### Registro del servidor

Cada petición tiene un `id`, y la consola de `npm run dev` muestra las tres llamadas sin credenciales:

```
[debate c0319593] petición: «¿Debería prohibirse el móvil...» openai=optimista mistral=esceptico rondas=1 inicia=openai
[debate c0319593] → ollama   GET /api/tags (comprobación previa de la moderadora)
[debate c0319593] ← ollama   OK, modelo deepseek-r1:8b disponible
[debate c0319593] → openai   turno 1 (ronda 1, perfil optimista, modelo gpt-4.1-mini)
[debate c0319593] ← openai   OK 3255 ms, 652 caracteres
[debate c0319593] → mistral  turno 2 (ronda 1, perfil esceptico, modelo mistral-small-latest)
[debate c0319593] ← mistral  OK 1504 ms, 631 caracteres
[debate c0319593] → ollama   moderación con deepseek-r1:8b (2 intervenciones)
[debate c0319593] ← ollama   OK … ms, 2 acuerdos, 2 desacuerdos
[debate c0319593] ✓ debate completado en … ms
```

## Pruebas para la entrega

En [pruebas/](pruebas/) hay un JSON por prueba. Envíalos con `--data-binary @archivo` (así se
respetan las tildes y la «¿» en Windows). En PowerShell usa `curl.exe`, no el alias `curl`.

```powershell
# 1. Debate completo (deja visible la consola de npm run dev para el registro)
curl.exe -s -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/debate.json" -o pruebas/salida-debate.json

# 2. Personalidades: misma pregunta, solo cambia el perfil de OpenAI (optimista → provocador)
curl.exe -s -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/debate-perfil-cambiado.json" -o pruebas/salida-perfil-cambiado.json

# 3. Entrada inválida (400; en la consola: "No se contacta con ningún modelo")
curl.exe -s -w "\nHTTP %{http_code}\n" -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/pregunta-vacia.json"
curl.exe -s -w "\nHTTP %{http_code}\n" -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/perfil-desconocido.json"

# 4. Ollama no disponible: ciérralo (icono de la bandeja → Quit) y lanza un debate
curl.exe -s -w "\nHTTP %{http_code}\n" -X POST http://localhost:3000/api/debate -H "Content-Type: application/json" --data-binary "@pruebas/debate.json"
#    → 503 {"error":{"parte":"ollama","tipo":"no_disponible",...}}
#    Vuelve a abrir Ollama (o "ollama serve") y repite la prueba 1: el debate se completa.
```

**Cómo llega el perfil al modelo** (prueba 2): el body trae `perfiles.openai = "provocador"` →
`validarConfig` comprueba que existe en `PERFILES` → `systemParticipante("openai", "provocador")`
construye el mensaje `system` con el nombre y las instrucciones del perfil ("Eres provocador e
irónico. Llevas la contraria…") y se usa la temperatura del perfil (0.9 en lugar de 0.8). Ese
mensaje va el primero en la llamada a `https://api.openai.com/v1/chat/completions`. El perfil de
Mistral no cambia, así que la diferencia de tono en OpenAI (y en cómo le responde Mistral) se debe a
ese perfil. Compara el `texto` del turno 1 en `salida-debate.json` y `salida-perfil-cambiado.json`.

## Despliegue en Vercel: por qué falla Ollama y cómo se resuelve

### 1. Por qué falla

En Vercel, las rutas `/api/*` se ejecutan como funciones en los servidores de Vercel, no en tu
ordenador. Para ese código, `http://localhost:11434` es **la propia máquina de Vercel**, donde no hay
ningún Ollama. Tu Ollama está en tu PC, detrás de tu router, y Vercel no puede llegar a él. Por eso
`POST /api/debate` en Vercel responde `503` con `parte: "ollama"` (de forma controlada).

### 2. Solución: el navegador llama a Ollama

La página tiene el selector **"Dónde se ejecuta"**:

- **Servidor** → `POST /api/debate` (lo que se evalúa en 0613; funciona en local).
- **Navegador → tu Ollama** → el navegador orquesta el debate con
  [lib/debate/stream-reply.ts](lib/debate/stream-reply.ts), `streamReply(provider, messages, signal)`:
  - `"ollama"`: `fetch` desde el navegador a `NEXT_PUBLIC_OLLAMA_URL/api/chat` (por defecto
    `http://localhost:11434`, modelo `NEXT_PUBLIC_OLLAMA_MODEL`), añade el system prompt de la
    moderadora y lee el NDJSON línea a línea. Si no conecta, explica qué revisar.
  - `"openai"` / `"mistral"`: siguen pasando por `/api/openai` y `/api/mistral`, porque las claves no
    pueden ir al navegador. Esas rutas solo aceptan un perfil válido y el system prompt lo pone el
    servidor.

### 3. Configurar Ollama para aceptar tu web de Vercel (CORS)

Por defecto Ollama solo acepta orígenes locales. Añade tu dominio con `OLLAMA_ORIGINS` y **reinicia
Ollama** (ciérralo desde la bandeja y vuelve a abrirlo):

```powershell
# Windows (permanente, para tu usuario)
setx OLLAMA_ORIGINS "https://tu-app.vercel.app,http://localhost:3000"
```

```bash
# macOS (app):        launchctl setenv OLLAMA_ORIGINS "https://tu-app.vercel.app"
# Linux (systemd):    sudo systemctl edit ollama
#                     [Service]
#                     Environment="OLLAMA_ORIGINS=https://tu-app.vercel.app"
```

Comprobación: la respuesta debe incluir `Access-Control-Allow-Origin: https://tu-app.vercel.app`. Si
el origen no está permitido, Ollama responde `403`.

```bash
curl.exe -i -X OPTIONS http://localhost:11434/api/chat -H "Origin: https://tu-app.vercel.app" -H "Access-Control-Request-Method: POST"
```

### 4. Limitaciones

- **Navegadores**: Chrome, Edge y Firefox dejan que una página HTTPS llame a `http://localhost`
  (Chrome puede pedir permiso de "acceso a la red local"). Safari y Brave lo bloquean.
- **Quién puede usarla**: solo quien tenga Ollama con `deepseek-r1:8b` en **su propio** ordenador y tu
  dominio en `OLLAMA_ORIGINS`. Para cualquier otro visitante, la moderación falla.
- **Qué queda visible en el navegador**: la URL y el modelo de Ollama (`NEXT_PUBLIC_*`), el prompt de
  la moderadora, la transcripción y las peticiones a `/api/openai` y `/api/mistral`. Nunca las API
  keys. Pero cualquiera puede llamar a esas dos rutas y gastar tu cuota: en producción añade un límite
  de peticiones o autenticación.
- **Alternativa** para que la app pública use siempre tu Ollama: exponerlo con un túnel (Cloudflare
  Tunnel, Tailscale Funnel, ngrok) protegido con un token, guardar esa URL y el token como variables de
  servidor en Vercel y dejar que `/api/debate` lo llame desde el servidor. También puedes alojar el
  modelo en un servidor propio o usar la API cloud de DeepSeek. Con el túnel, tu PC tiene que estar
  encendido y con Ollama abierto.

---

# Anexo: API de agentes IA (Ollama + DeepSeek)

La API anterior sigue disponible (página de pruebas en `/agentes`). Funciona sobre:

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

| Método | Ruta                   | Descripción                                         |
| ------ | ---------------------- | --------------------------------------------------- |
| GET    | `/api/health`          | Estado de Ollama y DeepSeek                         |
| GET    | `/api/models`          | Modelos disponibles por proveedor                   |
| GET    | `/api/agents`          | Lista de agentes y sus herramientas                 |
| POST   | `/api/agents/:id/chat` | Conversar con un agente                             |
| POST   | `/api/equipo`          | Flujo multiagente planificador → ejecutor → revisor |

### Body de `POST /api/agents/:id/chat` y `POST /api/equipo`

```jsonc
{
  "message": "¿Cuánto es 1234 * 5678 / 3?", // o "messages": [{ "role": "user", "content": "..." }, ...]
  "provider": "ollama", // "ollama" (por defecto) | "deepseek"
  "model": "deepseek-r1:8b", // opcional, si no se usa el del .env
  "think": false, // devolver el razonamiento por separado
  "max_tokens": 2048, // tope por llamada al modelo (incluye razonamiento)
  "stream": false, // true → Server-Sent Events
  "ejecutor": "asistente", // solo /api/equipo: agente que resuelve la tarea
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

| Evento        | Contenido                                         |
| ------------- | ------------------------------------------------- |
| `start`       | Empieza un agente (`agent`, `provider`, `model`)  |
| `thinking`    | Trozo de razonamiento (`delta`)                   |
| `content`     | Trozo de respuesta (`delta`)                      |
| `tool_call`   | El agente llama a una herramienta (`call`)        |
| `tool_result` | Resultado de la herramienta (`result`)            |
| `done`        | Un agente terminó (incluye sub-agentes delegados) |
| `end`         | Fin de la petición: resultado final completo      |
| `error`       | Error (`message`)                                 |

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

| id             | Rol                                                  | Herramientas                              |
| -------------- | ---------------------------------------------------- | ----------------------------------------- |
| `asistente`    | Propósito general                                    | calculadora, fecha_hora                   |
| `programador`  | Escribe, explica y depura código                     | —                                         |
| `traductor`    | Traducciones                                         | —                                         |
| `planificador` | Divide un objetivo en pasos                          | —                                         |
| `revisor`      | Revisa un borrador y entrega la versión final        | —                                         |
| `orquestador`  | Delega en los demás agentes y combina sus respuestas | consultar_agente, calculadora, fecha_hora |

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
