# Asistente IA (Etapa 7)

## Flujo

```
Navegador (chat.js) ──fetch──► Express /api/v1/ai-assistant ──webhook──► n8n (agente + OpenAI)
                                   ▲  valida sesión y permisos                │
                                   │  guarda el historial                     │ propone operaciones
                                   └──── /api/v1/ai-service ◄─────────────────┘ (secreto + delegación)
```

- El navegador **nunca** habla con n8n ni conoce su URL, tokens ni secretos.
- n8n no se conecta a MySQL: solo llama a Express.
- La IA no ejecuta nada por sí sola: **propone** operaciones; el administrador las confirma en una tarjeta del chat.

## Variables de entorno

| Variable | Descripción |
|---|---|
| `N8N_WEBHOOK_URL` | URL de producción del webhook del workflow principal. |
| `N8N_WEBHOOK_TOKEN` | Express la envía como `Authorization: Bearer …`. Configúrala como credencial *Header Auth* del nodo Webhook. |
| `N8N_SERVICE_SECRET` | ≥ 32 caracteres. n8n la envía en `X-Service-Token`; también firma las delegaciones. |
| `N8N_API_BASE_URL` | URL con la que n8n alcanza a Express (por defecto `APP_URL`). En Docker: `http://host.docker.internal:3000`. |
| `N8N_TIMEOUT_MS` | Tiempo máximo de espera del agente (60000). |
| `AI_ACTION_TTL_MINUTES` | Vigencia de una operación pendiente (10). |

Sin `N8N_WEBHOOK_URL` y `N8N_SERVICE_SECRET` el chat se muestra, pero avisa que no está configurado.

## Contrato del webhook (Express → n8n)

`POST N8N_WEBHOOK_URL` con JSON:

```json
{
  "event": "chat.message",
  "conversationId": 12,
  "sessionId": "biblioteca-3-12",
  "message": "¿Qué libros de programación tenemos disponibles?",
  "sentAt": "2026-12-02T18:00:00.000Z",
  "administrator": { "id": 3, "name": "Ana Pérez", "permissions": ["books.view", "loans.create"] },
  "delegationToken": "<token firmado>",
  "apiBaseUrl": "http://host.docker.internal:3000/api/v1"
}
```

- `sessionId` es la clave estable para la **memoria** del agente (una por administrador y conversación).
- `administrator.permissions` informa al agente qué puede intentar; Express vuelve a validar siempre.

**Respuesta esperada** (JSON; también se aceptan un arreglo de items de n8n, el campo `output` del AI Agent o texto plano):

```json
{ "reply": "Encontré 3 libros…", "data": { "type": "table", "title": "Libros", "columns": [{"key":"title","label":"Título"}], "rows": [{"title":"Clean Code"}] } }
```

`data` es opcional: `table` (≤ 10 columnas, ≤ 50 filas) o `list` (≤ 50 elementos). Cualquier otra forma se descarta. El texto se muestra siempre como texto plano (nunca HTML).

Errores: timeout → 504; n8n caído o con error → 502 con mensaje genérico (el detalle solo queda en el log del servidor).

## Operaciones que modifican datos (n8n → Express)

`POST {apiBaseUrl}/ai-service/actions/propose`

Cabeceras: `X-Service-Token: <N8N_SERVICE_SECRET>` y `X-Delegation-Token: <delegationToken recibido>`.

```json
{ "type": "loan.create", "payload": { "clientId": 7, "copyIds": [2, 5], "dueAt": "2026-12-20T23:59:59.000Z" } }
```

| Tipo | Permiso requerido | Datos (`payload`, esquema estricto) |
|---|---|---|
| `loan.create` | `loans.create` | `clientId`, `copyIds[1..20]`, `dueAt?`, `notes?` |
| `return.register` | `returns.create` | `loanDetailId`, `copyCondition` (`good`/`damaged`/`lost`), `observations?` |
| `client.set_status` | `clients.disable` | `clientId`, `status` (`active`/`inactive`/`blocked`) |

Respuestas: `201` con `actionId`, `summary` y `expiresAt`; `422` si las reglas de negocio lo impiden (cliente inactivo, ejemplar no disponible, límite excedido…) con un mensaje que el agente debe explicar al usuario; `403` si el administrador no tiene el permiso; `400` si los datos o el tipo no son válidos; `401` si el secreto o la delegación no son válidos o expiraron.

`GET {apiBaseUrl}/ai-service/ping` (mismas cabeceras) sirve para probar las credenciales.

### Garantías de seguridad

- La **delegación** es un token HMAC con vigencia corta ligado a un administrador y una conversación: n8n solo puede actuar en nombre de quien está conversando y con sus permisos vigentes (se consultan en MySQL en cada llamada).
- La operación se guarda con una **huella SHA-256** de `tipo + datos`. Al confirmar se revalida el permiso, el esquema y la huella; si algo cambió, no se ejecuta.
- Una confirmación solo funciona una vez (reserva atómica) y solo para el administrador dueño de la conversación; vence a los `AI_ACTION_TTL_MINUTES`.
- Se registran en auditoría (origen `ai`): mensajes (solo longitud), propuestas, confirmaciones, cancelaciones y fallos.
- Límites: 20 mensajes/minuto por administrador, una solicitud en curso por conversación, máx. 5 operaciones pendientes por conversación, mensajes de hasta 2000 caracteres.

## Estado de la ejecución

La Etapa 9 habilita los ejecutores transaccionales para registrar préstamos, devoluciones y cambios de estado de clientes. La propuesta conserva su payload y huella, y al confirmar Express vuelve a validar permisos, vigencia, disponibilidad y reglas de negocio antes de modificar datos. Las operaciones se registran en auditoría con origen `ai`.

## Probar sin n8n

```bash
npm run mock:n8n   # simulador en http://127.0.0.1:5678/webhook/biblioteca-chat
```

Pon esa URL en `N8N_WEBHOOK_URL` (y los dos secretos en `.env`). Mensajes de prueba: `demo tabla`, `demo lista`, `demo error`, `demo lento`, `prepara un préstamo para el cliente 1 con el ejemplar 2`, `bloquea al cliente 3`.

## Endpoints del navegador (`/api/v1/ai-assistant`, permiso `ai.use`)

| Método y ruta | Descripción |
|---|---|
| `GET /status` | ¿Está configurado n8n? |
| `GET /conversations`, `POST /conversations` | Listar / crear |
| `GET /conversations/:id` | Mensajes (últimos 200) con sus tarjetas de acción |
| `DELETE /conversations/:id` | Archivar (cancela pendientes) |
| `POST /conversations/:id/messages` | Enviar mensaje `{ "content": "…" }` |
| `POST /actions/:id/confirm` · `POST /actions/:id/cancel` | Confirmar o cancelar una operación |

## Herramientas de consulta de libros (Etapa 8)

Rutas de **solo lectura** para el workflow 02 de n8n (`src/modules/ai-tools-books.routes.ts`). Misma autenticación que `actions/propose` (`X-Service-Token` + `X-Delegation-Token`) y, en cada llamada, se comprueba en MySQL que el administrador esté activo y tenga `ai.use` y `books.view`.

| Ruta | Parámetros | Devuelve |
|---|---|---|
| `GET /ai-service/books/search` | `query`, `author`, `category`, `isbn`, `availability` (`available`/`unavailable`), `limit` (máx. 10) | `total`, `shown`, `books[]` (id, título, autores, categoría, ISBN, año, ejemplares, disponibles) |
| `GET /ai-service/books/:id` | — | Detalle, descripción recortada a 400 caracteres y hasta 15 ejemplares con su estado |
| `GET /ai-service/authors` | `search` | Hasta 10 autores con su número de libros |
| `GET /ai-service/categories` | — | Categorías activas con su número de libros |

Las respuestas son compactas a propósito (modelos locales con ventana pequeña). Para generar un token de prueba: `npm run ai:token -- <idAdministrador>`. Guía de n8n y Ollama: `n8n/README.md`.
