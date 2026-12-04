# Interfaz administrativa (Etapas 5 y 6)

Todo el panel vive dentro de la misma aplicación Express: **EJS + HTML + CSS + JavaScript vanilla (módulos ES) + Bootstrap 5 + Fetch API**. No existe ningún proceso de compilación del frontend.

## Cómo está organizada

| Capa | Archivos | Responsabilidad |
|---|---|---|
| Configuración declarativa | `src/ui/modules.ts` | Columnas, filtros, formularios, detalle y acciones de cada módulo, y el menú lateral. Sin lógica de negocio. |
| Rutas web | `src/routes/web.routes.ts` | Revalida sesión, cuenta activa y permisos en MySQL en cada página; renderiza el layout. |
| Plantillas | `src/views/admin/**` | `layout.ejs`, `partials/*`, `crud/{index,form,detail}.ejs` y vistas propias (dashboard, loans/new, statistics, roles, settings, profile). |
| JavaScript del navegador | `src/public/js/*.js` | `core.js` (API, DOM seguro, modales, formatos, selector con búsqueda), `forms.js`, `crud.js` y un script por vista especial. |
| Estilos | `src/public/css/admin-ui.css` | Se carga después de `admin.css`. |
| Servicios/API | `src/modules/*.routes.ts` | Reglas de negocio, validación Zod y auditoría. Las vistas solo consumen `/api/v1`. |

Decisiones técnicas:

- Un motor CRUD genérico (`crud.js`) construye listados, formularios y detalles a partir de `modules.ts`; así los diez módulos comparten comportamiento (búsqueda, filtros, paginación en el servidor, estados vacío/carga/error, confirmaciones, validación en cliente y errores por campo devueltos por Zod) sin duplicar código. Las pantallas con flujo propio (nuevo préstamo, estadísticas, roles, configuración, perfil, dashboard) tienen plantilla y script dedicados.
- El contenido de la API se inserta siempre con `textContent` (nunca `innerHTML`). La política CSP del proyecto no permite scripts ni estilos en línea; las plantillas no los usan.
- Las operaciones se envían con Fetch + cabecera `X-CSRF-Token`. Los datos de página se entregan en un bloque `application/json` (`#page-data`) escapado.
- Los permisos ocultan botones en la interfaz, pero **la API siempre vuelve a validarlos**.

## Rutas web

| Ruta | Permiso | Descripción |
|---|---|---|
| `/admin` | `dashboard.view` | Resumen, gráficas y actividad |
| `/admin/profile` | sesión | Datos de cuenta y cambio de contraseña |
| `/admin/books`, `/new`, `/:id`, `/:id/edit` | `books.*` | Libros |
| `/admin/authors` … | `authors.manage` | Autores |
| `/admin/categories` … | `categories.manage` | Categorías |
| `/admin/copies` … | `copies.view` / `copies.manage` | Ejemplares |
| `/admin/clients` … | `clients.*` | Clientes |
| `/admin/loans`, `/admin/loans/new`, `/admin/loans/:id` | `loans.view` / `loans.create` | Préstamos |
| `/admin/returns`, `/admin/returns/new` | `returns.view` / `returns.create` | Historial y registro de devoluciones |
| `/admin/fines`, `/admin/fines/:id` | `fines.view` | Multas, pagos y condonaciones |
| `/admin/statistics` | `statistics.view` | Estadísticas y exportación CSV |
| `/admin/audit`, `/admin/audit/:id` | `audit.view` | Auditoría |
| `/admin/administrators` … | `administrators.*` | Administradores |
| `/admin/roles` | `roles.manage` | Roles y matriz de permisos |
| `/admin/settings` | `settings.manage` | Configuración de préstamos y multas |

## Matriz de trazabilidad

| Módulo | Endpoints (`/api/v1`) | Rutas web | Plantillas EJS | JS | Operaciones desde el navegador |
|---|---|---|---|---|---|
| Autenticación / perfil | `auth/login`, `auth/logout`, `auth/me`, `auth/change-password` | `/login`, `/admin/profile` | `login.ejs`, `profile/index.ejs` | `login.js`, `profile.js`, `admin.js` | Iniciar/cerrar sesión, cambiar contraseña |
| Dashboard | `system/dashboard` | `/admin` | `dashboard.ejs` | `dashboard.js` | Indicadores, gráficas, top de libros, devoluciones y movimientos recientes |
| Libros | `catalog/admin/books` (GET, GET/:id, GET/:id/copies, POST, PATCH, DELETE) | `/admin/books…` | `crud/*` | `crud.js`, `forms.js` | Listar, buscar, filtrar (categoría, autor, estado, disponibilidad), alta, edición (con autores), detalle con ejemplares, eliminación lógica |
| Autores | `catalog/admin/authors` | `/admin/authors…` | `crud/*` | `crud.js` | Listar, buscar, alta, edición, detalle con libros |
| Categorías | `catalog/admin/categories` (+ `/status`) | `/admin/categories…` | `crud/*` | `crud.js` | Listar, alta, edición, activar/desactivar, detalle con libros |
| Ejemplares | `copies` (GET, GET/:id, `/movements`, POST, PATCH, `/status`) | `/admin/copies…` | `crud/*` | `crud.js` | Listar, buscar por código, filtrar por libro/estado, alta, edición, cambio de estado, historial de movimientos |
| Clientes | `clients` (GET, GET/:id, `/loans`, POST, PATCH, `/status`) | `/admin/clients…` | `crud/*` | `crud.js` | Listar, filtrar, alta, edición, activar/desactivar/bloquear, historial y préstamos activos/vencidos |
| Préstamos | `loans` (GET, GET/:id, POST, `/cancel`), `lookups/*` | `/admin/loans`, `/new`, `/:id` | `crud/*`, `loans/new.ejs` | `crud.js`, `loans-new.js` | Listar con filtros y fechas, registrar con resumen y confirmación, detalle, cancelar |
| Devoluciones | `returns`, `loans/pending-returns`, `loans/:id/returns` | `/admin/returns`, `/new` | `crud/*` | `crud.js` | Historial, buscar pendientes, ver retraso y multa estimada, registrar con condición y observaciones |
| Multas | `fines` (GET, GET/:id, `/payments`, `/waive`) | `/admin/fines…` | `crud/*` | `crud.js` | Listar, detalle, registrar pagos, condonar |
| Estadísticas | `statistics/summary`, `statistics/export` | `/admin/statistics` | `statistics/index.ejs` | `statistics.js` | Filtros por fecha y agrupación, gráficas, rankings, exportar 6 reportes CSV |
| Auditoría | `system/audit`, `system/audit/filters`, `system/audit/:id` | `/admin/audit…` | `crud/*` | `crud.js` | Filtrar por administrador, acción, entidad, origen y fechas; ver datos antes/después |
| Administradores | `admin/administrators` (GET, GET/:id, POST, PATCH, `/roles`, `/status`) | `/admin/administrators…` | `crud/*` | `crud.js` | Listar, alta, edición, cambio de roles, activar/desactivar/bloquear |
| Roles y permisos | `admin/roles` (GET, POST, PATCH, `/permissions`) | `/admin/roles` | `roles/index.ejs` | `roles.js` | Crear/editar/desactivar roles, matriz de permisos |
| Configuración | `system/settings` | `/admin/settings` | `settings/index.ejs` | `settings.js` | Editar duración, límites y reglas de multas |
| Asistente IA | `ai-assistant/*` (estado, conversaciones, mensajes, confirmar/cancelar acciones) | `/admin/ai-assistant` | `ai-assistant/index.ejs` | `chat.js` (+ `chat.css`) | Chat con historial, nueva/archivar conversación, tablas y listas, tarjetas de confirmación. Ver `docs/ai-assistant.md` |

## Pendientes conocidos

- Recuperación de contraseña por correo (requiere un servicio de correo; no forma parte de esta etapa).
- Pruebas automatizadas (Etapa 10). En esta etapa se verificó con `tsc`, `node --check` y el renderizado de las 38 vistas EJS.
