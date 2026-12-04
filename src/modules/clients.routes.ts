import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { requireAuth, requirePermission } from './auth.middleware.js';
import { asyncHandler, audit, fail, like, listParams, ok, okPage, positiveId, rows, run, searchText, Where } from './http.js';

export const clientsRouter = Router();
clientsRouter.use(requireAuth);
const emptyToNull = (v: unknown): unknown => (typeof v === 'string' && v.trim() === '' ? null : v);
const clientSchema = z.object({ firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100), email: z.preprocess(emptyToNull, z.string().trim().email().max(190).nullable().optional()), phone: z.preprocess(emptyToNull, z.string().trim().max(30).nullable().optional()), address: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()), notes: z.preprocess(emptyToNull, z.string().max(10000).nullable().optional()) });
clientsRouter.get('/', requirePermission('clients.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query);
    const search = searchText(req.query.search);
    const status = String(req.query.status ?? '');
    const where = new Where().add('c.deleted_at IS NULL');
    if (search) where.add('(c.first_name LIKE ? OR c.last_name LIKE ? OR CONCAT(c.first_name,\' \',c.last_name) LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)', like(search), like(search), like(search), like(search), like(search));
    if (['active', 'inactive', 'blocked'].includes(status)) where.add('c.status=?', status);
    const [total] = await rows(`SELECT COUNT(*) AS total FROM clients c WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT c.id,c.first_name,c.last_name,c.email,c.phone,c.address,c.status,c.created_at,
      (SELECT COUNT(*) FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=c.id AND ld.status='active') AS active_loans,
      (SELECT COUNT(*) FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=c.id AND ld.status='active' AND ld.due_at<NOW()) AS overdue_loans
    FROM clients c WHERE ${where.sql} ORDER BY c.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    okPage(res, data, Number(total?.total ?? 0), params);
}));
// Historial de préstamos de un cliente: ?scope=all|active|overdue
clientsRouter.get('/:id/loans', requirePermission('clients.view'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const params = listParams(req.query);
    const scope = String(req.query.scope ?? 'all');
    const where = new Where().add('l.client_id=?', id);
    if (scope === 'active') where.add(`ld.status='active'`);
    if (scope === 'overdue') where.add(`ld.status='active' AND ld.due_at<NOW()`);
    const [total] = await rows(`SELECT COUNT(*) AS total FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT ld.id,l.id AS loan_id,l.loan_number,l.loan_date,b.title,cp.copy_code,ld.due_at,ld.returned_at,
      CASE WHEN ld.status='active' AND ld.due_at<NOW() THEN 'overdue' ELSE ld.status END AS status
    FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id
    WHERE ${where.sql} ORDER BY ld.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    okPage(res, data, Number(total?.total ?? 0), params);
}));
clientsRouter.get('/:id', requirePermission('clients.view'), asyncHandler(async (req, res) => { const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; } const [client] = await rows(`SELECT c.*,(SELECT COUNT(*) FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=c.id AND ld.status='active') AS active_loans,(SELECT COUNT(*) FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=c.id AND ld.status='active' AND ld.due_at<NOW()) AS overdue_loans,(SELECT COUNT(*) FROM loans l WHERE l.client_id=c.id) AS total_loans FROM clients c WHERE c.id=? AND c.deleted_at IS NULL`, [id]); if (!client) { fail(res, 404, 'Cliente no encontrado.'); return; } ok(res, client); }));
clientsRouter.post('/', requirePermission('clients.create'), validate(clientSchema), asyncHandler(async (req, res) => { const b = req.body; const r = await run('INSERT INTO clients(first_name,last_name,email,phone,address,notes) VALUES(?,?,?,?,?,?)', [b.firstName, b.lastName, b.email ?? null, b.phone ?? null, b.address ?? null, b.notes ?? null]); await audit(req, 'clients.create', 'client', r.insertId, null, b); ok(res, { id: r.insertId }, 201); }));
clientsRouter.patch('/:id', requirePermission('clients.update'), validate(clientSchema.partial()), asyncHandler(async (req, res) => { const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; } const [before] = await rows('SELECT * FROM clients WHERE id=? AND deleted_at IS NULL', [id]); if (!before) { fail(res, 404, 'Cliente no encontrado.'); return; } const columns: Record<string, string> = { firstName: 'first_name', lastName: 'last_name', email: 'email', phone: 'phone', address: 'address', notes: 'notes' }; const entries = Object.entries(req.body).filter(([k]) => columns[k]); if (!entries.length) { fail(res, 400, 'No hay campos para actualizar.'); return; } await run(`UPDATE clients SET ${entries.map(([k]) => `${columns[k]}=?`).join(',')},updated_at=NOW() WHERE id=?`, [...entries.map(([, v]) => v ?? null), id]); await audit(req, 'clients.update', 'client', id, before, req.body); ok(res, { id }); }));
clientsRouter.patch('/:id/status', requirePermission('clients.disable'), asyncHandler(async (req, res) => { const id = positiveId(req.params.id); const status = z.enum(['active', 'inactive', 'blocked']).parse(req.body.status); if (!id) { fail(res, 400, 'Identificador inválido.'); return; } const result = await run('UPDATE clients SET status=?,updated_at=NOW() WHERE id=? AND deleted_at IS NULL', [status, id]); if (!result.affectedRows) { fail(res, 404, 'Cliente no encontrado.'); return; } await audit(req, 'clients.status', 'client', id, null, { status }); ok(res, { id, status }); }));
