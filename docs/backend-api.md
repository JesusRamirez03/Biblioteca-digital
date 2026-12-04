# Backend API — Etapa 4

Prefijo: `/api/v1`. Respuesta estándar: `{ success, data }` o `{ success: false, message }`.

## Sesión y CSRF
- `GET /auth/csrf`: entrega el token CSRF.
- `POST /auth/login`: `{ email, password }`.
- `POST /auth/logout`.
- `GET /auth/me`.

Para peticiones mutables del navegador enviar `X-CSRF-Token` con el token recibido en `/auth/csrf`. La sesión usa cookie HttpOnly.

## Catálogo público
- `GET /catalog/books?search=&page=&limit=`
- `GET /catalog/books/:id`
- `GET /catalog/categories`
- `GET /catalog/authors?search=`

## Administración y operación (requieren sesión y permiso)
- Libros: `GET /catalog/admin/books`, `POST /catalog/admin/books`, `PATCH /catalog/admin/books/:id`, `DELETE /catalog/admin/books/:id`.
- Categorías: `GET|POST /catalog/admin/categories`.
- Autores: `GET|POST /catalog/admin/authors`.
- Clientes: `GET|POST /clients`, `GET /clients/:id`, `PATCH /clients/:id`, `PATCH /clients/:id/status`.
- Administradores: `GET|POST /admin/administrators`, `PUT /admin/administrators/:id/roles`, `PATCH /admin/administrators/:id/status`.
- Roles: `GET|POST /admin/roles`, `PUT /admin/roles/:id/permissions`.
- Ejemplares: `GET|POST /copies`, `PATCH /copies/:id/status`.
- Préstamos: `GET|POST /loans`, `GET /loans/:id`, `POST /loans/:id/returns`, `POST /loans/:id/cancel`.
- Devoluciones: `GET /returns`.
- Multas: `GET /fines`, `POST /fines/:id/payments`, `POST /fines/:id/waive`.
- Sistema: `GET /system/dashboard`, `GET /system/settings`, `PATCH /system/settings/:key`, `GET /system/audit`.

## Crear primer administrador

Después de ejecutar migraciones y seeders:

```powershell
npm run admin:create -- "Nombre" "Apellido" admin@biblioteca.local "UnaContraseñaSeguraDe12+"
```

No existe una ruta pública para registrar administradores. El comando asigna el rol `administrador` creado por el seeder.

## Reglas transaccionales
- El préstamo bloquea filas de cliente y ejemplares, comprueba disponibilidad y límite, crea el préstamo y activa el bloqueo único del ejemplar dentro de una transacción.
- La devolución bloquea el detalle, impide devolver dos veces, libera el ejemplar, registra el movimiento y actualiza el estado del préstamo en una transacción.
- La multa se calcula al registrar la devolución: días de retraso menos tolerancia, tarifa diaria y máximo configurados. Se guardan snapshots de tarifa y tolerancia.
- Los pagos no pueden exceder el saldo pendiente. La condonación requiere permiso `fines.waive` y motivo.
- Las operaciones administrativas registran auditoría cuando la acción se completa.

La acumulación periódica de multas sobre préstamos que continúan abiertos y el programador de tareas quedan para una iteración posterior; esta versión calcula el importe al devolver el ejemplar.

## Cambios de la Etapa 6

Todos los listados paginados devuelven ahora `{ items, pagination: { page, limit, offset, count, total, pages } }` y aceptan `page`, `limit` y `search`.

Endpoints nuevos o ampliados (los existentes conservan su contrato):

- `catalog/admin/books|authors|categories`: filtros, `GET /:id`, `GET /:id/books|copies`, `PATCH` de autores y categorías, `PATCH /categories/:id/status`. Las rutas administrativas del catálogo pasan a `catalog-admin.routes.ts`.
- `clients`: filtro `status`, `GET /:id/loans?scope=all|active|overdue`.
- `copies`: filtros `search`, `status`, `bookId`; `GET /:id`, `GET /:id/movements`, `PATCH /:id`.
- `loans`: filtros `search`, `status` (incluye `overdue`), `clientId`, `from`, `to`; `GET /loans/pending-returns`.
- `returns`, `fines`: filtros y totales; `GET /fines/:id` con pagos y saldo.
- `system/audit`: filtros `administratorId`, `action`, `entityType`, `source`, `from`, `to`; `GET /audit/filters`, `GET /audit/:id`.
- `system/dashboard`: añade clientes, vencimientos próximos, tendencia de 14 días, top de libros, devoluciones y movimientos recientes.
- `admin/administrators`: filtros, `GET /:id`, `PATCH /:id`. `admin/roles`: `PATCH /:id`. Un administrador solo puede asignar roles y conceder permisos que él mismo posee.
- `auth/change-password`.
- `statistics/summary` y `statistics/export?report=loans|returns|top-books|top-clients|overdue|inventory` (CSV).
- `lookups/clients|copies/available|books|authors|categories|roles|loan-settings`: búsquedas para los selectores (máx. 20 resultados).
