# n8n — Workflows de Biblioteca Digital (Etapas 8 y 9)

Los workflows exportados conectan el agente principal con herramientas de Express. Importa los JSON de `workflows/` en este orden: 02, 03, 04, 05, 06, 07 y finalmente 01 (agente principal).

## Credencial obligatoria

En n8n crea una credencial **Header Auth** llamada `Biblioteca Servicio`:

- Header name: `X-Service-Token`
- Header value: el mismo `N8N_SERVICE_SECRET` configurado en Express.

Asigna esa credencial a todos los nodos HTTP Request de los workflows 02–07. Los nodos también envían `X-Delegation-Token`, que el workflow principal recibe desde Express y pasa como dato fijo. No lo configures como valor escrito por el modelo.

En `.env` de Express configura:

```env
N8N_WEBHOOK_URL=http://localhost:5678/webhook/biblioteca-chat
N8N_WEBHOOK_TOKEN=un-token-aleatorio-de-16-o-mas-caracteres
N8N_SERVICE_SECRET=un-secreto-aleatorio-de-32-o-mas-caracteres
N8N_API_BASE_URL=http://host.docker.internal:3000/api/v1
N8N_TIMEOUT_MS=180000
AI_ACTION_TTL_MINUTES=10
```

Si Express y n8n corren en contenedores de la misma red, utiliza el nombre del servicio de Express en `N8N_API_BASE_URL`. Si n8n corre en Docker y Express en Windows, `host.docker.internal` suele ser la dirección apropiada.

## Workflows

| JSON | Herramienta / función |
|---|---|
| `01 - Agente Principal Biblioteca.json` | Webhook, agente, memoria y herramientas |
| `02-consultas-de-libros.json` | Libros, autores, categorías y disponibilidad |
| `03 - Administración de clientes.json` | Buscar clientes, detalle, historial y proponer cambio de estado |
| `04 - Préstamos y devoluciones.json` | Consultar circulación y proponer préstamo/devolución |
| `05 - Vencimientos.json` | Próximos vencimientos, vencidos y resumen |
| `06 - Reportes.json` | Resumen, inventario, libros populares, clientes y movimientos |
| `07 - Análisis inteligente.json` | Recuperación de datos reales para análisis del agente |

## Regla crítica de seguridad

n8n solo consulta o prepara propuestas. Nunca se conecta directamente a MySQL ni ejecuta operaciones de escritura. Los préstamos, devoluciones y cambios de estado se guardan como acciones pendientes y solo se ejecutan cuando el administrador confirma la tarjeta correspondiente en el chat de Express. Express revalida permisos, datos, vigencia y disponibilidad antes de escribir.

## Prueba

Consulta `docs/ai-integration-stage-9.md` para el procedimiento de extremo a extremo, endpoints, permisos, tipos de acciones y pruebas negativas.
