import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from './auth.middleware.js';
import { asyncHandler, audit, dateParam, fail, like, listParams, ok, okPage, positiveId, rows, run, searchText, Where } from './http.js';

export const systemRouter = Router();
systemRouter.use(requireAuth);

const n = (value: unknown): number => Number(value ?? 0);

// ----- Dashboard -----------------------------------------------------------
systemRouter.get('/dashboard', requirePermission('dashboard.view'), asyncHandler(async (_req, res) => {
    const [books] = await rows('SELECT COUNT(*) AS total FROM books WHERE deleted_at IS NULL');
    const [copies] = await rows(`SELECT COUNT(*) AS total,COALESCE(SUM(status='available'),0) AS available,COALESCE(SUM(status='on_loan'),0) AS on_loan FROM book_copies WHERE deleted_at IS NULL`);
    const [clients] = await rows(`SELECT COUNT(*) AS total,COALESCE(SUM(status='active'),0) AS active FROM clients WHERE deleted_at IS NULL`);
    const [loans] = await rows(`SELECT COUNT(*) AS total FROM loans WHERE status IN ('active','partially_returned')`);
    const [overdue] = await rows(`SELECT COUNT(*) AS total FROM loan_details WHERE status='active' AND due_at<NOW()`);
    const [dueSoon] = await rows(`SELECT COUNT(*) AS total FROM loan_details WHERE status='active' AND due_at>=NOW() AND due_at<DATE_ADD(NOW(),INTERVAL 3 DAY)`);
    const [fines] = await rows(`SELECT COALESCE(SUM(f.amount-(SELECT COALESCE(SUM(fp.amount),0) FROM fine_payments fp WHERE fp.fine_id=f.id)),0) AS outstanding FROM fines f WHERE f.status IN ('pending','partially_paid')`);
    const recentReturns = await rows(`SELECT r.id,r.returned_at,r.copy_condition,b.title,CONCAT(c.first_name,' ',c.last_name) AS client,l.loan_number
    FROM returns r JOIN loan_details ld ON ld.id=r.loan_detail_id JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id ORDER BY r.id DESC LIMIT 6`);
    const topBooks = await rows(`SELECT b.id,b.title,COUNT(*) AS loans FROM loan_details ld JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id JOIN loans l ON l.id=ld.loan_id WHERE l.status<>'cancelled' GROUP BY b.id,b.title ORDER BY loans DESC,b.title LIMIT 5`);
    const activity = await rows(`SELECT m.id,m.movement_type,m.new_status,m.moved_at,cp.copy_code,b.title,CONCAT(a.first_name,' ',a.last_name) AS administrator
    FROM copy_movements m JOIN book_copies cp ON cp.id=m.copy_id JOIN books b ON b.id=cp.book_id LEFT JOIN administrators a ON a.id=m.administrator_id ORDER BY m.moved_at DESC,m.id DESC LIMIT 8`);
    const loansDaily = await rows(`SELECT DATE(loan_date) AS day,COUNT(*) AS total FROM loans WHERE status<>'cancelled' AND loan_date>=DATE_SUB(CURDATE(),INTERVAL 13 DAY) GROUP BY DATE(loan_date)`);
    const returnsDaily = await rows(`SELECT DATE(returned_at) AS day,COUNT(*) AS total FROM returns WHERE returned_at>=DATE_SUB(CURDATE(),INTERVAL 13 DAY) GROUP BY DATE(returned_at)`);
    const key = (value: unknown): string => value instanceof Date ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` : String(value).slice(0, 10);
    const loanMap = new Map(loansDaily.map((r) => [key(r.day), n(r.total)]));
    const returnMap = new Map(returnsDaily.map((r) => [key(r.day), n(r.total)]));
    const trend = Array.from({ length: 14 }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() - (13 - i));
        const day = key(d);
        return { day, loans: loanMap.get(day) ?? 0, returns: returnMap.get(day) ?? 0 };
    });
    ok(res, {
        books: n(books?.total),
        copies: { total: n(copies?.total), available: n(copies?.available), onLoan: n(copies?.on_loan) },
        totalClients: n(clients?.total), activeClients: n(clients?.active),
        activeLoans: n(loans?.total), overdueCopies: n(overdue?.total), dueSoonCopies: n(dueSoon?.total),
        outstandingFines: n(fines?.outstanding),
        recentReturns, topBooks, activity, trend
    });
}));

// ----- Configuración -------------------------------------------------------
systemRouter.get('/settings', requirePermission('settings.manage'), asyncHandler(async (_req, res) => ok(res, await rows('SELECT setting_key,setting_value,description,updated_at FROM library_settings ORDER BY setting_key'))));

systemRouter.patch('/settings/:key', requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const key = z.string().min(1).max(100).parse(req.params.key);
    const validators: Record<string, z.ZodTypeAny> = {
        loan_duration_days: z.number().int().min(1).max(365), max_active_loans_per_client: z.number().int().min(1).max(50),
        fine_enabled: z.boolean(), fine_daily_rate: z.number().min(0).max(10000), fine_grace_days: z.number().int().min(0).max(365),
        fine_max_amount: z.number().min(0).max(1000000), fine_currency: z.string().length(3)
    };
    const validator = validators[key];
    if (!validator) { fail(res, 400, 'Esta configuración no se puede modificar desde este endpoint.'); return; }
    const value = validator.parse(req.body.value);
    const [before] = await rows('SELECT setting_value FROM library_settings WHERE setting_key=?', [key]);
    if (!before) { fail(res, 404, 'Configuración no encontrada.'); return; }
    await run('UPDATE library_settings SET setting_value=?,updated_by=?,updated_at=NOW() WHERE setting_key=?', [JSON.stringify(value), req.session.administrator!.id, key]);
    await audit(req, 'settings.update', 'setting', key, before, { value });
    ok(res, { key, value });
}));

// ----- Auditoría -----------------------------------------------------------
systemRouter.get('/audit/filters', requirePermission('audit.view'), asyncHandler(async (_req, res) => {
    const actions = await rows('SELECT DISTINCT action FROM audit_logs ORDER BY action');
    const entityTypes = await rows('SELECT DISTINCT entity_type FROM audit_logs ORDER BY entity_type');
    const administrators = await rows(`SELECT id,CONCAT(first_name,' ',last_name) AS name FROM administrators WHERE deleted_at IS NULL ORDER BY first_name,last_name`);
    ok(res, { actions: actions.map((a) => a.action), entityTypes: entityTypes.map((e) => e.entity_type), administrators });
}));

systemRouter.get('/audit', requirePermission('audit.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query, 20);
    const search = searchText(req.query.search);
    const adminId = positiveId(req.query.administratorId);
    const action = searchText(req.query.action); const entityType = searchText(req.query.entityType);
    const source = String(req.query.source ?? '');
    const from = dateParam(req.query.from); const to = dateParam(req.query.to);
    const where = new Where();
    if (search) where.add('(al.action LIKE ? OR al.entity_type LIKE ? OR al.entity_id LIKE ?)', like(search), like(search), like(search));
    if (adminId) where.add('al.administrator_id=?', adminId);
    if (action) where.add('al.action=?', action);
    if (entityType) where.add('al.entity_type=?', entityType);
    if (['web', 'api', 'ai', 'system'].includes(source)) where.add('al.source=?', source);
    if (from) where.add('al.created_at>=?', `${from} 00:00:00`);
    if (to) where.add('al.created_at<=?', `${to} 23:59:59`);
    const [total] = await rows(`SELECT COUNT(*) AS total FROM audit_logs al WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT al.id,al.administrator_id,al.action,al.entity_type,al.entity_id,al.source,al.ip_address,al.created_at,CONCAT(a.first_name,' ',a.last_name) AS administrator,a.email
    FROM audit_logs al LEFT JOIN administrators a ON a.id=al.administrator_id WHERE ${where.sql} ORDER BY al.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    okPage(res, data, n(total?.total), params);
}));

systemRouter.get('/audit/:id', requirePermission('audit.view'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const [entry] = await rows(`SELECT al.*,CONCAT(a.first_name,' ',a.last_name) AS administrator,a.email FROM audit_logs al LEFT JOIN administrators a ON a.id=al.administrator_id WHERE al.id=?`, [id]);
    if (!entry) { fail(res, 404, 'Evento no encontrado.'); return; }
    ok(res, entry);
}));
