import { eq } from 'drizzle-orm';
import { db, mysqlPool } from '../../config/database.js';
import { librarySettings, permissions, rolePermissions, roles } from '../schema/index.js';

const permissionCatalog = [
  ['dashboard.view', 'Ver dashboard', 'dashboard'],
  ['administrators.view', 'Consultar administradores', 'administrators'],
  ['administrators.create', 'Registrar administradores', 'administrators'],
  ['administrators.update', 'Editar administradores', 'administrators'],
  ['administrators.disable', 'Activar o desactivar administradores', 'administrators'],
  ['roles.manage', 'Administrar roles y permisos', 'roles'],
  ['clients.view', 'Consultar clientes', 'clients'],
  ['clients.create', 'Registrar clientes', 'clients'],
  ['clients.update', 'Editar clientes', 'clients'],
  ['clients.disable', 'Activar o desactivar clientes', 'clients'],
  ['books.view', 'Consultar libros', 'books'],
  ['books.create', 'Registrar libros', 'books'],
  ['books.update', 'Editar libros', 'books'],
  ['books.delete', 'Eliminar libros lógicamente', 'books'],
  ['authors.manage', 'Administrar autores', 'authors'],
  ['categories.manage', 'Administrar categorías', 'categories'],
  ['copies.view', 'Consultar ejemplares', 'copies'],
  ['copies.manage', 'Administrar ejemplares', 'copies'],
  ['loans.view', 'Consultar préstamos', 'loans'],
  ['loans.create', 'Registrar préstamos', 'loans'],
  ['loans.cancel', 'Cancelar préstamos', 'loans'],
  ['returns.view', 'Consultar devoluciones', 'returns'],
  ['returns.create', 'Registrar devoluciones', 'returns'],
  ['fines.view', 'Consultar multas', 'fines'],
  ['fines.pay', 'Registrar pagos de multas', 'fines'],
  ['fines.waive', 'Condonar multas', 'fines'],
  ['statistics.view', 'Consultar estadísticas y reportes', 'statistics'],
  ['audit.view', 'Consultar auditoría', 'audit'],
  ['settings.manage', 'Administrar configuración de biblioteca', 'settings'],
  ['ai.use', 'Utilizar el asistente de IA', 'ai']
] as const;

const roleCatalog = [
  {
    code: 'administrador', name: 'Administrador', description: 'Acceso completo a la administración de la biblioteca.',
    permissions: permissionCatalog.map(([code]) => code)
  },
  {
    code: 'bibliotecario', name: 'Bibliotecario', description: 'Gestión diaria de catálogo, clientes, préstamos y devoluciones.',
    permissions: ['dashboard.view', 'clients.view', 'clients.create', 'clients.update', 'books.view', 'books.create', 'books.update', 'authors.manage', 'categories.manage', 'copies.view', 'copies.manage', 'loans.view', 'loans.create', 'returns.view', 'returns.create', 'fines.view', 'fines.pay', 'statistics.view', 'ai.use']
  },
  {
    code: 'supervisor', name: 'Supervisor', description: 'Supervisión de operaciones, reportes y auditoría.',
    permissions: ['dashboard.view', 'administrators.view', 'clients.view', 'clients.create', 'clients.update', 'books.view', 'books.create', 'books.update', 'books.delete', 'authors.manage', 'categories.manage', 'copies.view', 'copies.manage', 'loans.view', 'loans.create', 'loans.cancel', 'returns.view', 'returns.create', 'fines.view', 'fines.pay', 'fines.waive', 'statistics.view', 'audit.view', 'ai.use']
  },
  {
    code: 'asistente', name: 'Asistente', description: 'Acceso operativo limitado para atención y circulación.',
    permissions: ['dashboard.view', 'clients.view', 'clients.create', 'books.view', 'authors.manage', 'categories.manage', 'copies.view', 'loans.view', 'loans.create', 'returns.view', 'returns.create', 'fines.view', 'ai.use']
  }
] as const;

async function upsertPermission(code: string, name: string, module: string): Promise<number> {
  const [existing] = await db.select({ id: permissions.id }).from(permissions).where(eq(permissions.code, code)).limit(1);
  if (existing) {
    await db.update(permissions).set({ name, module }).where(eq(permissions.id, existing.id));
    return existing.id;
  }
  const result = await db.insert(permissions).values({ code, name, module });
  return Number(result[0].insertId);
}

async function ensureRole(code: string, name: string, description: string): Promise<{ id: number; created: boolean }> {
  const [existing] = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, code)).limit(1);
  if (existing) return { id: existing.id, created: false };
  const result = await db.insert(roles).values({ code, name, description, isSystem: true, isActive: true });
  return { id: Number(result[0].insertId), created: true };
}

async function seed(): Promise<void> {
  const permissionIds = new Map<string, number>();
  for (const [code, name, module] of permissionCatalog) {
    permissionIds.set(code, await upsertPermission(code, name, module));
  }

  for (const role of roleCatalog) {
    const roleRecord = await ensureRole(role.code, role.name, role.description);
    if (!roleRecord.created) continue;
    for (const permissionCode of role.permissions) {
      const permissionId = permissionIds.get(permissionCode);
      if (!permissionId) continue;
      await db.insert(rolePermissions).values({ roleId: roleRecord.id, permissionId });
    }
  }

  const settings = [
    { settingKey: 'loan_duration_days', settingValue: 14, description: 'Duración estándar de un préstamo en días.' },
    { settingKey: 'max_active_loans_per_client', settingValue: 5, description: 'Máximo de ejemplares activos por cliente.' },
    { settingKey: 'fine_enabled', settingValue: true, description: 'Habilita el cálculo automático de multas por retraso.' },
    { settingKey: 'fine_calculation_mode', settingValue: 'daily_until_return', description: 'Método de cálculo: acumula por día mientras el ejemplar siga vencido.' },
    { settingKey: 'fine_currency', settingValue: 'MXN', description: 'Moneda utilizada para registrar multas y pagos.' },
    { settingKey: 'fine_daily_rate', settingValue: 5, description: 'Importe provisional en MXN por cada día de retraso.' },
    { settingKey: 'fine_grace_days', settingValue: 0, description: 'Días de tolerancia antes de generar multa.' },
    { settingKey: 'fine_max_amount', settingValue: 500, description: 'Importe máximo provisional de multa por ejemplar.' }
  ];
  for (const setting of settings) {
    const [existing] = await db.select({ key: librarySettings.settingKey })
      .from(librarySettings).where(eq(librarySettings.settingKey, setting.settingKey)).limit(1);
    if (!existing) await db.insert(librarySettings).values(setting);
  }

  console.info('Seed de Biblioteca Digital completado.');
}

seed()
  .catch((error: unknown) => {
    console.error('Error al ejecutar seeders:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mysqlPool.end();
  });
