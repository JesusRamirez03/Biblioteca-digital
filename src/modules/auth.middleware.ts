import type { Request, RequestHandler } from 'express';
import { fail, rows } from './http.js';

export const requireAuth: RequestHandler = (req, res, next) => {
  if (!req.session.administrator) { fail(res, 401, 'Debes iniciar sesión.'); return; }
  next();
};

/**
 * Vuelve a consultar en MySQL el estado de la cuenta y los permisos vigentes del administrador
 * y actualiza la sesión. Devuelve false si la cuenta ya no está activa (la sesión se destruye).
 */
/** Permisos vigentes de un administrador activo, o null si la cuenta no existe o no está activa. */
export async function fetchPermissions(administratorId: number): Promise<string[] | null> {
  const [admin] = await rows('SELECT status FROM administrators WHERE id=? AND deleted_at IS NULL LIMIT 1', [administratorId]);
  if (!admin || admin.status !== 'active') return null;
  const permissions = await rows(`SELECT DISTINCT p.code FROM permissions p
    INNER JOIN role_permissions rp ON rp.permission_id=p.id
    INNER JOIN administrator_roles ar ON ar.role_id=rp.role_id
    INNER JOIN roles r ON r.id=ar.role_id
    WHERE ar.administrator_id=? AND r.is_active=1`, [administratorId]);
  return permissions.map((item) => String(item.code));
}

/**
 * Vuelve a consultar en MySQL el estado de la cuenta y los permisos vigentes del administrador
 * y actualiza la sesión. Devuelve false si la cuenta ya no está activa (la sesión se destruye).
 */
export async function refreshPermissions(req: Request): Promise<boolean> {
  const current = req.session.administrator;
  if (!current) return false;
  const permissions = await fetchPermissions(current.id);
  if (!permissions) {
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    return false;
  }
  current.permissions = permissions;
  return true;
}

/** Exige al menos uno de los permisos indicados (se revalidan contra MySQL en cada llamada). */
export function requireAnyPermission(...required: string[]): RequestHandler {
  return (req, res, next) => {
    void (async () => {
      if (!req.session.administrator) { fail(res, 401, 'Debes iniciar sesión.'); return; }
      if (!(await refreshPermissions(req))) { fail(res, 401, 'La cuenta no está activa.'); return; }
      const granted = req.session.administrator!.permissions;
      if (!required.some((permission) => granted.includes(permission))) { fail(res, 403, 'No tienes permiso para realizar esta acción.'); return; }
      next();
    })().catch(next);
  };
}

export function requirePermission(permission: string): RequestHandler {
  return requireAnyPermission(permission);
}
