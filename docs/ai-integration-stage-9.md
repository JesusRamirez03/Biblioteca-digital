# Etapa 9 — Herramientas e integración Express ↔ n8n

## Alcance implementado

Esta etapa conecta los sub-workflows de n8n con herramientas delegadas de Express. n8n no accede a MySQL ni ejecuta SQL. Las lecturas pasan por `/api/v1/ai-service`; las escrituras se preparan como acciones pendientes y se ejecutan únicamente al confirmar la tarjeta en el chat.

### Seguridad de cada llamada

- `X-Service-Token`: credencial Header Auth de n8n cuyo valor debe coincidir con `N8N_SERVICE_SECRET`.
- `X-Delegation-Token`: token firmado por Express para un administrador y una conversación concretos, con expiración corta.
- Express vuelve a consultar los permisos vigentes del administrador en cada llamada.
- La conversación debe seguir activa y pertenecer al administrador delegado.
- El token de delegación, la URL interna y el secreto no se exponen al navegador ni se dejan al control del modelo.

## Endpoints para herramientas n8n

Todos se encuentran bajo `N8N_API_BASE_URL` (por ejemplo `http://host.docker.internal:3000/api/v1`).

| Método | Endpoint | Permiso | Uso |
|---|---|---|---|
| GET | `/ai-service/ping` | `ai.use` | Verificar delegación |
| GET | `/ai-service/books/search` | `books.view` + `ai.use` | Buscar por texto, autor, categoría, ISBN y disponibilidad |
| GET | `/ai-service/books/:id` | `books.view` + `ai.use` | Detalle y ejemplares |
| GET | `/ai-service/authors` | `books.view` + `ai.use` | Consultar autores |
| GET | `/ai-service/categories` | `books.view` + `ai.use` | Consultar categorías |
| GET | `/ai-service/clients` | `clients.view` + `ai.use` | Buscar clientes |
| GET | `/ai-service/clients/:id` | `clients.view` + `ai.use` | Detalle de cliente |
| GET | `/ai-service/clients/:id/loans` | `clients.view` + `ai.use` | Historial `all`, `active` u `overdue` |
| GET | `/ai-service/loans` | `loans.view` + `ai.use` | Buscar préstamos, detalle, pendientes o vencidos |
| GET | `/ai-service/due` | `loans.view` + `ai.use` | Próximos vencimientos, vencidos y resumen |
| GET | `/ai-service/statistics` | `statistics.view` + `ai.use` | Resumen, inventario, préstamos, libros populares, clientes activos y movimientos |
| POST | `/ai-service/actions/propose` | permiso específico + `ai.use` | Crear propuesta pendiente de confirmación |

### Tipos de acciones disponibles

| Tipo | Permiso | Payload |
|---|---|---|
| `loan.create` | `loans.create` | `{ "clientId": 1, "copyIds": [1, 2], "notes": "..." }` |
| `return.register` | `returns.create` | `{ "loanDetailId": 1, "copyCondition": "good", "observations": "..." }` |
| `client.set_status` | `clients.disable` | `{ "clientId": 1, "status": "inactive" }` |

`POST /actions/propose` no modifica libros, clientes, ejemplares ni préstamos. Guarda la propuesta, el hash canónico del payload, el permiso requerido, la vista previa y su expiración. El chat la presenta al administrador. Al confirmar, Express vuelve a validar permisos, esquema, hash, vigencia y reglas de negocio. La reserva de la acción es atómica para impedir doble ejecución. La escritura y el registro de auditoría de la operación se realizan dentro de una transacción MySQL.

## Workflows actualizados

- `01 - Agente Principal Biblioteca.json`: reglas del agente y datos de delegación inyectados a los sub-workflows.
- `02-consultas-de-libros.json`: usa la ruta protegida `/ai-service/books/search`.
- `03 - Administración de clientes.json`: búsqueda, detalle, historial y propuesta de cambio de estado.
- `04 - Préstamos y devoluciones.json`: consultas de circulación y propuestas de préstamo/devolución.
- `05 - Vencimientos.json`: consulta vencimientos y normaliza la salida para devolver filas reales (`cliente`, `título`, `número`, `código de ejemplar`, `fecha de vencimiento`) y paginación; elimina URL y token de la salida del sub-workflow.
- `06 - Reportes.json`: estadísticas administrativas reales.
- `07 - Análisis inteligente.json`: recupera datos agregados para que el agente los analice; no inventa métricas.

## Configuración de n8n

1. En n8n crea o revisa la credencial **Biblioteca Servicio** de tipo **Header Auth**.
2. Nombre del header: `X-Service-Token`.
3. Valor: exactamente el mismo `N8N_SERVICE_SECRET` de Express.
4. Asigna esa credencial a cada nodo HTTP Request de los workflows 02 a 07.
5. En `.env`, configura `N8N_SERVICE_SECRET` (mínimo 32 caracteres), `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_TOKEN` y `N8N_API_BASE_URL`.
6. Si n8n corre en Docker y Express en Windows, normalmente `N8N_API_BASE_URL=http://host.docker.internal:3000/api/v1`. No uses `localhost` desde el contenedor n8n para alcanzar al host.
7. Importa de nuevo los JSON actualizados o reemplaza los workflows existentes. Revisa los IDs de credenciales y vuelve a seleccionar **Biblioteca Servicio** si n8n no conserva la asociación.
8. En el workflow principal, verifica que `apiBaseUrl` y `delegationToken` sean expresiones fijas procedentes del Webhook; no deben ser parámetros generados por el modelo.
9. En el sub-workflow 05, confirma que `Express - Consultar vencimientos` esté conectado a `Preparar resultado para el agente`. Ese nodo final debe ser el último nodo y no debe devolver `delegationToken`, URL ni encabezados.

## Prueba manual de extremo a extremo

1. Inicia MySQL y Express; comprueba `GET http://localhost:3000/api/v1/health`.
2. Inicia n8n y verifica que el workflow principal esté activo y que `N8N_WEBHOOK_URL` apunte a su webhook de producción.
3. Inicia sesión en Biblioteca Digital con un administrador que tenga `ai.use` y los permisos de consulta correspondientes.
4. En `/ai-assistant`, pregunta por libros disponibles, clientes, préstamos vencidos y estadísticas. Contrasta cada respuesta con las pantallas administrativas. Para probar vencimientos próximos, usa: `Consulta los préstamos que vencerán durante los próximos 7 días.` La respuesta debe incluir las filas devueltas con cliente, libro y fecha exacta; si no hay filas, debe indicarlo explícitamente. No debe mostrar token, URL ni metadatos técnicos.
5. Pide preparar un préstamo para un cliente activo y uno o más ejemplares disponibles. Debe aparecer una tarjeta `pending`; antes de pulsar Confirmar no debe cambiar el estado de ningún ejemplar.
6. Confirma desde la tarjeta. Verifica el préstamo, `loan_details`, `active_copy_loans`, el estado `on_loan`, el movimiento y el registro `audit_logs` con `source='ai'`.
7. Repite con una devolución. Verifica `returns`, el estado final del ejemplar, el movimiento, posible multa y auditoría.
8. Prepara una segunda operación y cancélala; debe permanecer sin cambios de negocio.
9. Prueba permisos insuficientes, token vencido, conversación archivada, payload alterado y doble confirmación: deben rechazarse sin duplicar operaciones.

## Limitaciones deliberadas

- Las consultas de vencimientos no envían correos ni notificaciones.
- El análisis inteligente solo puede fundamentar conclusiones en los resultados recuperados. El endpoint no genera conclusiones estadísticas por sí solo.
- La confirmación se realiza desde Express, no desde n8n. No se acepta una confirmación textual genérica del modelo.
- Esta etapa agrega integración; no cambia el esquema de la base de datos ni requiere una migración nueva.
