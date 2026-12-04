# Modelo de base de datos — Biblioteca Digital

Motor: MySQL 8.4. ORM: Drizzle ORM (`drizzle-orm/mysql2`). La fuente de definición del esquema es `src/database/schema/tables.ts`; las relaciones de consultas de Drizzle están en `src/database/schema/relations.ts`.

## Tablas incluidas

| Grupo | Tablas | Responsabilidad |
|---|---|---|
| Acceso | `administrators`, `roles`, `permissions`, `administrator_roles`, `role_permissions` | Cuentas administrativas, RBAC configurable y asignación muchos-a-muchos. |
| Catálogo | `books`, `authors`, `book_authors`, `categories` | Libros, autores, relación de coautoría y clasificación. |
| Inventario | `book_copies`, `copy_movements` | Ejemplares físicos y trazabilidad de sus cambios de estado. |
| Circulación | `clients`, `loans`, `loan_details`, `active_copy_loans`, `returns` | Clientes, préstamos de uno o varios ejemplares, devoluciones parciales y control de ejemplares activos. |
| Multas | `fines`, `fine_payments` | Multas por ejemplar vencido, pagos parciales/totales y condonaciones auditables. |
| Sistema | `library_settings`, `audit_logs` | Configuración operativa y registro de acciones administrativas, API, IA y sistema. |

Total: 20 tablas.

## Relaciones principales

- Un libro pertenece opcionalmente a una categoría y puede tener varios autores mediante `book_authors`.
- Un libro tiene muchos ejemplares (`book_copies`). El código de ejemplar es único globalmente.
- Un cliente puede tener muchos préstamos. Un préstamo contiene uno o varios `loan_details`, cada uno ligado a un ejemplar y una fecha de vencimiento propia.
- `active_copy_loans` usa `copy_id` como clave primaria. La aplicación debe insertar esta fila dentro de la misma transacción que crea el detalle del préstamo. La clave primaria impide que el mismo ejemplar figure simultáneamente en dos préstamos activos, incluso ante solicitudes concurrentes.
- Cada detalle de préstamo puede tener una devolución y una multa. Las devoluciones parciales se representan por separado por cada `loan_detail`.
- `copy_movements` conserva el historial de entradas, préstamos, devoluciones, mantenimiento y cambios de condición del ejemplar.
- Los roles y permisos son datos; los módulos no deben codificar los nombres de roles como reglas de autorización. Las comprobaciones se realizan por códigos de permiso.

## Estados

- Administradores: `active`, `inactive`, `locked`.
- Clientes: `active`, `inactive`, `blocked`.
- Ejemplares: `available`, `on_loan`, `damaged`, `lost`, `maintenance`.
- Préstamos: `active`, `partially_returned`, `returned`, `cancelled`.
- Detalles: `active`, `returned`, `lost`, `cancelled`.
- Multas: `pending`, `partially_paid`, `paid`, `waived`.

## Multas automáticas

El esquema permite una multa por cada ejemplar del préstamo. Guarda una copia de la tarifa diaria y de los días de tolerancia vigentes al momento de generar la multa, para que cambios posteriores de configuración no alteren multas anteriores. `amount`, `days_overdue` y `calculated_through` permiten acumular el importe conforme pasan los días. Los pagos se guardan como movimientos separados en `fine_payments`.

El seeder carga valores iniciales configurables: tarifa de **5 MXN por día**, cero días de tolerancia, máximo de **500 MXN por ejemplar**, préstamos de 14 días y máximo de 5 ejemplares activos por cliente. Son valores iniciales provisionales; deben revisarse en la configuración de la biblioteca antes de operar. El cálculo periódico y la liquidación transaccional de multas se implementarán en el módulo de préstamos/devoluciones de la Etapa 4, no en el seeder.

## Eliminación e integridad

- Libros, clientes, categorías y ejemplares contemplan `deleted_at` o estado para baja lógica; los registros históricos de préstamos no se deben borrar físicamente.
- Las relaciones históricas usan `RESTRICT` cuando borrar el padre dañaría la trazabilidad.
- Las tablas puente usan `CASCADE` para limpiar asignaciones dependientes al eliminar un registro maestro de forma permitida.
- Los administradores referenciados por auditoría, movimientos, pagos y devoluciones se conservan como `NULL` al eliminar una cuenta, manteniendo el evento histórico.
- MySQL 8.4 aplica las restricciones `CHECK` incluidas para importes no negativos y pagos positivos.

## Ejecución

```powershell
npm install
Copy-Item .env.example .env
# Configura DB_HOST, DB_PORT, DB_USER, DB_PASSWORD y DB_NAME
npm run db:migrate
npm run db:seed
```

Para cambios futuros del modelo, editar primero `src/database/schema/` y generar una migración con:

```powershell
npm run db:generate
npm run db:migrate
```

No ejecutar `db:push` en producción. La migración inicial de esta entrega está en `drizzle/0000_initial_library_schema.sql` y su journal en `drizzle/meta/_journal.json`.
