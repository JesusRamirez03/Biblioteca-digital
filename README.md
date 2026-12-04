# Biblioteca Digital

Aplicación fullstack en un único proyecto Express. El servidor renderiza vistas EJS y expone la API REST.

## Tecnologías

- Node.js 22 LTS
- Express 5 + TypeScript
- EJS, HTML, CSS y JavaScript vanilla
- Bootstrap 5
- MySQL 8.4
- Drizzle ORM + Drizzle Kit
- Zod, sesiones persistidas en MySQL, Helmet, rate limiting y CSRF

## Requisitos

- Node.js 22 o superior
- npm 10 o superior
- Docker Desktop con Docker Compose

## Instalación en Windows PowerShell

1. Extrae el ZIP en:

   `C:\Users\PC PRIDE WHITE WHALE\Downloads\Biblioteca-digital`

2. Abre PowerShell en esa carpeta.

3. Crea tu archivo de entorno:

   ```powershell
   Copy-Item .env.example .env
   ```

4. Edita `.env` y cambia `SESSION_SECRET` por una cadena aleatoria de al menos 32 caracteres. `DB_NAME`, `DB_USER` y `DB_PASSWORD` también configuran las credenciales iniciales del contenedor MySQL; `MYSQL_ROOT_PASSWORD` define la contraseña de root.

5. Instala dependencias:

   ```powershell
   npm install
   ```

6. Inicia MySQL:

   ```powershell
   docker compose up -d
   ```

7. Comprueba que el contenedor esté saludable:

   ```powershell
   docker compose ps
   ```

8. Inicia Express:

   ```powershell
   npm run dev
   ```

Abre `http://localhost:3000`.

## Endpoints de comprobación

- Página inicial: `GET /`
- Salud web: `GET /health`
- Salud API: `GET /api/v1/health`

## Comandos disponibles

- `npm run dev`: servidor de desarrollo.
- `npm run typecheck`: verificación TypeScript.
- `npm run build`: compilación TypeScript y copia de vistas EJS/archivos estáticos.
- `npm start`: ejecutar compilación.
- `npm run db:generate`: generar migraciones Drizzle.
- `npm run db:migrate`: ejecutar migraciones.
- `npm run db:push`: sincronización directa de esquema (reservar para desarrollo).
- `npm run db:studio`: abrir Drizzle Studio.
- `npm run db:seed`: insertar o actualizar roles, permisos y configuración inicial.

## Base de datos

Docker publica MySQL en el puerto `3307` del equipo y el contenedor escucha en `3306`. La aplicación usa `127.0.0.1:3307`.

La Etapa 3 incorpora 20 tablas para administradores, roles, permisos, clientes, catálogo, ejemplares, préstamos, devoluciones, multas, pagos, configuración y auditoría. El detalle del modelo y sus reglas se encuentra en `docs/database.md`.

Después de configurar `.env` y arrancar MySQL:

```powershell
npm run db:migrate
npm run db:seed
```

La tabla `sessions` continúa siendo creada por el almacén de sesiones al iniciar la aplicación. El seeder no crea una cuenta de administrador ni establece contraseñas predeterminadas; la creación segura de la primera cuenta se resolverá en el módulo de autenticación.

Los importes iniciales de multas (5 MXN/día, 0 días de tolerancia y máximo 500 MXN por ejemplar) son provisionales y configurables. Revisa `docs/database.md` antes de usar la biblioteca en operación real.

## Seguridad inicial

- Cookies de sesión `httpOnly`, `sameSite=lax` y `secure` en producción.
- Sesiones almacenadas en MySQL, no en MemoryStore.
- Helmet, límite general de solicitudes y limitador específico para autenticación.
- Middleware CSRF sincronizado para solicitudes que modifican estado.
- Validación de entorno y utilidad de validación Zod.
- Errores centralizados.

La configuración CSRF está preparada para formularios y solicitudes Fetch. Los formularios deberán enviar el token `csrfToken` y las llamadas Fetch deberán enviar el encabezado `x-csrf-token`.

## Alcance actual

Las Etapas 2 y 3 dejan lista la infraestructura Express y el modelo relacional inicial con sus migraciones y seeders. Todavía no se han implementado los flujos de autenticación, los CRUD, las operaciones transaccionales de préstamos/devoluciones ni el cálculo periódico de multas; corresponden a las etapas de backend posteriores.


## Etapa 4 — Backend API

Se agregaron módulos REST para autenticación por sesión, permisos RBAC dinámicos, administradores, catálogo, clientes, ejemplares, préstamos, devoluciones, multas, configuración, dashboard y auditoría. Consulta `docs/backend-api.md` para rutas y contratos. El primer administrador se crea mediante `npm run admin:create -- ...`; no hay registro público de administradores.


## Interfaz administrativa — Etapa 5

- Acceso: `/login`
- Panel: `/admin`
- Catálogo público: `/`
- Detalle de archivos y rutas: `docs/admin-ui.md`

Las páginas administrativas se muestran según los permisos del usuario autenticado. Los endpoints del backend conservan sus propias validaciones de sesión y permisos.


## Interfaces de los módulos — Etapa 6

Cada módulo del backend tiene su interfaz EJS conectada a la API real (libros, autores, categorías, ejemplares, clientes, préstamos, devoluciones, multas, estadísticas, auditoría, administradores, roles, configuración y perfil). El asistente IA se implementa en la Etapa 7.

- Arquitectura, rutas y matriz de trazabilidad: `docs/admin-ui.md`
- Endpoints nuevos o ampliados: sección «Cambios de la Etapa 6» de `docs/backend-api.md`
- No requiere dependencias nuevas: Chart.js y Bootstrap JS se cargan desde jsDelivr (ya permitido por la política CSP).


## Asistente IA — Etapa 7

Chat en `/admin/ai-assistant` (permiso `ai.use`) que se comunica con n8n a través de Express. Incluye historial, datos estructurados y confirmación de operaciones sensibles ligada a los datos exactos mostrados.

- Aplica la migración nueva: `npm run db:migrate` (tablas `ai_conversations`, `ai_messages`, `ai_pending_actions`).
- Variables nuevas en `.env.example`: `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_TOKEN`, `N8N_SERVICE_SECRET`, `N8N_API_BASE_URL`, `N8N_TIMEOUT_MS`, `AI_ACTION_TTL_MINUTES`.
- Para probar el chat sin n8n: `npm run mock:n8n` (simulador solo para desarrollo).
- Contrato del webhook, seguridad y flujo de confirmación: `docs/ai-assistant.md`.
