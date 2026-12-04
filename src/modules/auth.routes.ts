import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { authRateLimit } from '../middleware/security.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler, audit, fail, ok, rows, run } from './http.js';
import { requireAuth } from './auth.middleware.js';

export const authRouter = Router();
const loginSchema = z.object({ email: z.string().email().max(190), password: z.string().min(1).max(200) });

authRouter.get('/csrf', (req, res) => ok(res, { csrfToken: res.locals.csrfToken }));
authRouter.post('/login', authRateLimit, validate(loginSchema), asyncHandler(async (req, res) => {
  const email = String(req.body.email).trim().toLowerCase();
  const [admin] = await rows(`SELECT id, first_name, last_name, email, password_hash, status FROM administrators WHERE email = ? AND deleted_at IS NULL LIMIT 1`, [email]);
  if (!admin || admin.status !== 'active' || !(await bcrypt.compare(req.body.password, admin.password_hash))) {
    fail(res, 401, 'Correo o contraseña incorrectos.'); return;
  }
  const permissionRows = await rows(`SELECT DISTINCT p.code FROM permissions p
    INNER JOIN role_permissions rp ON rp.permission_id = p.id
    INNER JOIN administrator_roles ar ON ar.role_id = rp.role_id
    INNER JOIN roles r ON r.id = ar.role_id
    WHERE ar.administrator_id = ? AND r.is_active = 1`, [admin.id]);
  await new Promise<void>((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
  req.session.administrator = {
    id: Number(admin.id), firstName: admin.first_name, lastName: admin.last_name,
    email: admin.email, permissions: permissionRows.map((p) => String(p.code))
  };
  await run('UPDATE administrators SET last_login_at = NOW() WHERE id = ?', [admin.id]);
  await audit(req, 'auth.login', 'administrator', Number(admin.id));
  ok(res, { administrator: req.session.administrator });
}));

authRouter.post('/logout', requireAuth, asyncHandler(async (req, res) => {
  const id = req.session.administrator!.id;
  await audit(req, 'auth.logout', 'administrator', id);
  await new Promise<void>((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
  res.clearCookie('biblioteca.sid');
  ok(res, { message: 'Sesión cerrada.' });
}));

authRouter.get('/me', requireAuth, (req, res) => ok(res, { administrator: req.session.administrator }));

// Cambio de contraseña del administrador autenticado (módulo de perfil).
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12, 'La nueva contraseña debe tener al menos 12 caracteres.').max(200)
});
authRouter.post('/change-password', requireAuth, authRateLimit, validate(changePasswordSchema), asyncHandler(async (req, res) => {
  const id = req.session.administrator!.id;
  const [admin] = await rows('SELECT password_hash FROM administrators WHERE id=? AND deleted_at IS NULL', [id]);
  if (!admin || !(await bcrypt.compare(req.body.currentPassword, admin.password_hash))) { fail(res, 400, 'La contraseña actual no es correcta.'); return; }
  if (req.body.currentPassword === req.body.newPassword) { fail(res, 400, 'La nueva contraseña debe ser distinta de la actual.'); return; }
  const hash = await bcrypt.hash(req.body.newPassword, 12);
  await run('UPDATE administrators SET password_hash=?,password_changed_at=NOW(),updated_at=NOW() WHERE id=?', [hash, id]);
  await audit(req, 'auth.password_change', 'administrator', id);
  ok(res, { message: 'Contraseña actualizada.' });
}));
