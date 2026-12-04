import { Router, type Request } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { mysqlPool } from '../config/database.js';
import { requireAuth, requirePermission } from './auth.middleware.js';
import { asyncHandler, audit, fail, like, ok, okPage, listParams, positiveId, rows, run, searchText, Where } from './http.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);

const roleIdsSchema = z.array(z.number().int().positive()).min(1).max(20);

/** Un administrador solo puede asignar roles cuyos permisos él mismo posee. */
async function assertCanAssignRoles(req: Request, roleIds: number[]): Promise<string | null> {
    const own = new Set(req.session.administrator!.permissions);
    const placeholders = roleIds.map(() => '?').join(',');
    const found = await rows(`SELECT id FROM roles WHERE id IN (${placeholders}) AND is_active=1`, roleIds);
    if (found.length !== new Set(roleIds).size) return 'Alguno de los roles no existe o está inactivo.';
    const perms = await rows(`SELECT DISTINCT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id IN (${placeholders})`, roleIds);
    const missing = perms.map((p) => String(p.code)).filter((code) => !own.has(code));
    return missing.length ? 'No puedes asignar roles con permisos que tú no tienes.' : null;
}

// ----- Administradores -----------------------------------------------------
adminRouter.get('/administrators', requirePermission('administrators.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query);
    const search = searchText(req.query.search);
    const status = String(req.query.status ?? '');
    const roleId = positiveId(req.query.roleId);
    const where = new Where().add('a.deleted_at IS NULL');
    if (search) where.add('(a.first_name LIKE ? OR a.last_name LIKE ? OR a.email LIKE ?)', like(search), like(search), like(search));
    if (['active', 'inactive', 'locked'].includes(status)) where.add('a.status=?', status);
    if (roleId) where.add('EXISTS (SELECT 1 FROM administrator_roles x WHERE x.administrator_id=a.id AND x.role_id=?)', roleId);
    const [total] = await rows(`SELECT COUNT(*) AS total FROM administrators a WHERE ${where.sql}`, where.params);
    const data = await rows(`SELECT a.id,a.first_name,a.last_name,a.email,a.phone,a.status,a.last_login_at,a.created_at,
      (SELECT GROUP_CONCAT(r.name ORDER BY r.name SEPARATOR ', ') FROM administrator_roles ar JOIN roles r ON r.id=ar.role_id WHERE ar.administrator_id=a.id) AS roles
    FROM administrators a WHERE ${where.sql} ORDER BY a.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params);
    okPage(res, data, Number(total?.total ?? 0), params);
}));

adminRouter.get('/administrators/:id', requirePermission('administrators.view'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const [admin] = await rows('SELECT id,first_name,last_name,email,phone,status,last_login_at,created_at,updated_at FROM administrators WHERE id=? AND deleted_at IS NULL', [id]);
    if (!admin) { fail(res, 404, 'Administrador no encontrado.'); return; }
    const roles = await rows('SELECT r.id,r.code,r.name FROM administrator_roles ar JOIN roles r ON r.id=ar.role_id WHERE ar.administrator_id=? ORDER BY r.name', [id]);
    const permissions = await rows(`SELECT DISTINCT p.code,p.name,p.module FROM administrator_roles ar JOIN role_permissions rp ON rp.role_id=ar.role_id JOIN permissions p ON p.id=rp.permission_id JOIN roles r ON r.id=ar.role_id WHERE ar.administrator_id=? AND r.is_active=1 ORDER BY p.module,p.name`, [id]);
    ok(res, { ...admin, role_ids: roles.map((r) => Number(r.id)), roles_detail: roles, roles: roles.map((r) => r.name).join(', '), permissions });
}));

const adminCreateSchema = z.object({
    firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(190), password: z.string().min(12).max(200),
    phone: z.string().trim().max(30).nullable().optional(), roleIds: roleIdsSchema
});

adminRouter.post('/administrators', requirePermission('administrators.create'), asyncHandler(async (req, res) => {
    const b = adminCreateSchema.parse(req.body);
    const roleProblem = await assertCanAssignRoles(req, b.roleIds);
    if (roleProblem) { fail(res, 403, roleProblem); return; }
    const hash = await bcrypt.hash(b.password, 12);
    const connection = await mysqlPool.getConnection();
    let id = 0;
    try {
        await connection.beginTransaction();
        const [r] = await connection.execute('INSERT INTO administrators(first_name,last_name,email,password_hash,phone) VALUES(?,?,?,?,?)', [b.firstName, b.lastName, b.email.toLowerCase(), hash, b.phone || null]);
        id = (r as { insertId: number }).insertId;
        for (const roleId of new Set(b.roleIds)) await connection.execute('INSERT INTO administrator_roles(administrator_id,role_id,assigned_by) VALUES(?,?,?)', [id, roleId, req.session.administrator!.id]);
        await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    await audit(req, 'administrators.create', 'administrator', id, null, { ...b, password: '[REDACTED]' });
    ok(res, { id }, 201);
}));

adminRouter.patch('/administrators/:id', requirePermission('administrators.update'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const b = z.object({ firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100), email: z.string().trim().email().max(190), phone: z.string().trim().max(30).nullable().optional() }).partial().parse(req.body);
    const [before] = await rows('SELECT first_name,last_name,email,phone FROM administrators WHERE id=? AND deleted_at IS NULL', [id]);
    if (!before) { fail(res, 404, 'Administrador no encontrado.'); return; }
    const columns: Record<string, string> = { firstName: 'first_name', lastName: 'last_name', email: 'email', phone: 'phone' };
    const entries = Object.entries(b).filter(([k]) => columns[k]);
    if (!entries.length) { fail(res, 400, 'No hay campos para actualizar.'); return; }
    await run(`UPDATE administrators SET ${entries.map(([k]) => `${columns[k]}=?`).join(',')},updated_at=NOW() WHERE id=?`, [...entries.map(([k, v]) => k === 'email' ? String(v).toLowerCase() : (v || null)), id]);
    await audit(req, 'administrators.update', 'administrator', id, before, b);
    ok(res, { id });
}));

adminRouter.put('/administrators/:id/roles', requirePermission('administrators.update'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id);
    const roleIds = roleIdsSchema.parse(req.body.roleIds);
    if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    if (id === req.session.administrator!.id) { fail(res, 400, 'No puedes modificar tus propios roles.'); return; }
    const roleProblem = await assertCanAssignRoles(req, roleIds);
    if (roleProblem) { fail(res, 403, roleProblem); return; }
    const c = await mysqlPool.getConnection();
    try {
        await c.beginTransaction();
        const [adminRows] = await c.execute('SELECT id FROM administrators WHERE id=? AND deleted_at IS NULL FOR UPDATE', [id]);
        if (!(adminRows as unknown[]).length) { await c.rollback(); fail(res, 404, 'Administrador no encontrado.'); return; }
        await c.execute('DELETE FROM administrator_roles WHERE administrator_id=?', [id]);
        for (const roleId of new Set(roleIds)) await c.execute('INSERT INTO administrator_roles(administrator_id,role_id,assigned_by) VALUES(?,?,?)', [id, roleId, req.session.administrator!.id]);
        await c.commit();
    } catch (e) { await c.rollback(); throw e; } finally { c.release(); }
    await audit(req, 'administrators.roles', 'administrator', id, null, { roleIds });
    ok(res, { id, roleIds });
}));

adminRouter.patch('/administrators/:id/status', requirePermission('administrators.disable'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id);
    const status = z.enum(['active', 'inactive', 'locked']).parse(req.body.status);
    if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    if (id === req.session.administrator!.id && status !== 'active') { fail(res, 400, 'No puedes desactivar tu propia cuenta.'); return; }
    const r = await run('UPDATE administrators SET status=?,updated_at=NOW() WHERE id=? AND deleted_at IS NULL', [status, id]);
    if (!r.affectedRows) { fail(res, 404, 'Administrador no encontrado.'); return; }
    await audit(req, 'administrators.status', 'administrator', id, null, { status });
    ok(res, { id, status });
}));

// ----- Roles y permisos ----------------------------------------------------
adminRouter.get('/roles', requirePermission('roles.manage'), asyncHandler(async (req, res) => {
    const search = searchText(req.query.search);
    const roles = await rows(`SELECT r.id,r.code,r.name,r.description,r.is_system,r.is_active,
      (SELECT COUNT(*) FROM administrator_roles ar WHERE ar.role_id=r.id) AS administrators
    FROM roles r ${search ? 'WHERE r.name LIKE ? OR r.code LIKE ?' : ''} ORDER BY r.name`, search ? [like(search), like(search)] : []);
    const permissions = await rows('SELECT id,code,name,module FROM permissions ORDER BY module,name');
    const assignments = await rows('SELECT role_id,permission_id FROM role_permissions');
    ok(res, { roles, permissions, assignments, items: roles });
}));

adminRouter.post('/roles', requirePermission('roles.manage'), asyncHandler(async (req, res) => {
    const b = z.object({ code: z.string().regex(/^[a-z][a-z0-9_-]{1,59}$/, 'Usa minúsculas, números, guion o guion bajo (2 a 60).'), name: z.string().trim().min(1).max(100), description: z.string().trim().max(255).nullable().optional() }).parse(req.body);
    const r = await run('INSERT INTO roles(code,name,description,is_system,is_active) VALUES(?,?,?,0,1)', [b.code, b.name, b.description || null]);
    await audit(req, 'roles.create', 'role', r.insertId, null, b);
    ok(res, { id: r.insertId }, 201);
}));

adminRouter.patch('/roles/:id', requirePermission('roles.manage'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const b = z.object({ name: z.string().trim().min(1).max(100), description: z.string().trim().max(255).nullable(), isActive: z.boolean() }).partial().parse(req.body);
    const [role] = await rows('SELECT id,name,description,is_system,is_active FROM roles WHERE id=?', [id]);
    if (!role) { fail(res, 404, 'Rol no encontrado.'); return; }
    if (role.is_system && b.isActive === false) { fail(res, 409, 'Los roles del sistema no se pueden desactivar.'); return; }
    const sets: string[] = []; const values: unknown[] = [];
    if (b.name !== undefined) { sets.push('name=?'); values.push(b.name); }
    if (b.description !== undefined) { sets.push('description=?'); values.push(b.description || null); }
    if (b.isActive !== undefined) { sets.push('is_active=?'); values.push(b.isActive ? 1 : 0); }
    if (!sets.length) { fail(res, 400, 'No hay campos para actualizar.'); return; }
    await run(`UPDATE roles SET ${sets.join(',')},updated_at=NOW() WHERE id=?`, [...values, id]);
    await audit(req, 'roles.update', 'role', id, role, b);
    ok(res, { id });
}));

adminRouter.put('/roles/:id/permissions', requirePermission('roles.manage'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id);
    const permissionIds = z.array(z.number().int().positive()).max(200).parse(req.body.permissionIds);
    if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const [role] = await rows('SELECT id FROM roles WHERE id=?', [id]);
    if (!role) { fail(res, 404, 'Rol no encontrado.'); return; }
    // Solo se pueden conceder permisos que el administrador actual también posee.
    if (permissionIds.length) {
        const placeholders = permissionIds.map(() => '?').join(',');
        const requested = await rows(`SELECT id,code FROM permissions WHERE id IN (${placeholders})`, permissionIds);
        if (requested.length !== new Set(permissionIds).size) { fail(res, 400, 'Alguno de los permisos no existe.'); return; }
        const own = new Set(req.session.administrator!.permissions);
        if (requested.some((p) => !own.has(String(p.code)))) { fail(res, 403, 'No puedes conceder permisos que tú no tienes.'); return; }
    }
    // Los permisos del rol que el administrador actual no posee se conservan (no puede quitarlos).
    const own = new Set(req.session.administrator!.permissions);
    const current = await rows('SELECT p.id,p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=?', [id]);
    const preserved = current.filter((p) => !own.has(String(p.code))).map((p) => Number(p.id));
    const finalIds = [...new Set([...permissionIds, ...preserved])];
    const connection = await mysqlPool.getConnection();
    try {
        await connection.beginTransaction();
        await connection.execute('DELETE FROM role_permissions WHERE role_id=?', [id]);
        for (const permissionId of finalIds) await connection.execute('INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)', [id, permissionId]);
        await connection.commit();
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    await audit(req, 'roles.permissions', 'role', id, null, { permissionIds: finalIds });
    ok(res, { roleId: id, permissionIds: finalIds });
}));
