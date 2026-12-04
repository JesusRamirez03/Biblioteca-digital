import { Router } from 'express';
import { z } from 'zod';
import { mysqlPool } from '../config/database.js';
import { requireAuth, requirePermission } from './auth.middleware.js';
import { asyncHandler, audit, dateParam, fail, like, listParams, ok, okPage, positiveId, rows, run, searchText, Where } from './http.js';

export const circulationRouter = Router(); circulationRouter.use(requireAuth);
const read = (result: unknown): Array<Record<string, any>> => (result as [Array<Record<string, any>>, unknown])[0];
async function setting<T>(key: string, fallback: T): Promise<T> { const [r] = await rows('SELECT setting_value FROM library_settings WHERE setting_key=?', [key]); if (!r) return fallback; const v = r.setting_value; return (typeof v === 'string' ? JSON.parse(v) : v) as T; }

circulationRouter.get('/copies', requirePermission('copies.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query);
    const search = searchText(req.query.search);
    const status = String(req.query.status ?? '');
    const bookId = positiveId(req.query.bookId);
    const where = new Where().add('cp.deleted_at IS NULL');
    if (search) where.add('(cp.copy_code LIKE ? OR b.title LIKE ? OR b.isbn LIKE ?)', like(search), like(search), like(search));
    if (['available', 'on_loan', 'damaged', 'lost', 'maintenance'].includes(status)) where.add('cp.status=?', status);
    if (bookId) where.add('cp.book_id=?', bookId);
    const [total] = await rows(`SELECT COUNT(*) AS total FROM book_copies cp JOIN books b ON b.id=cp.book_id WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT cp.id,cp.book_id,cp.copy_code,cp.status,cp.acquisition_date,cp.acquisition_price,cp.condition_notes,cp.created_at,b.title,b.isbn
    FROM book_copies cp JOIN books b ON b.id=cp.book_id WHERE ${where.sql} ORDER BY cp.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    okPage(res, data, Number(total?.total ?? 0), params);
}));
circulationRouter.get('/copies/:id', requirePermission('copies.view'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const [copy] = await rows(`SELECT cp.id,cp.book_id,cp.copy_code,cp.status,cp.acquisition_date,cp.acquisition_price,cp.condition_notes,cp.created_at,cp.updated_at,b.title,b.isbn,
      (SELECT CONCAT(c.first_name,' ',c.last_name) FROM active_copy_loans acl JOIN loan_details ld ON ld.id=acl.loan_detail_id JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id WHERE acl.copy_id=cp.id) AS current_client,
      (SELECT ld.due_at FROM active_copy_loans acl JOIN loan_details ld ON ld.id=acl.loan_detail_id WHERE acl.copy_id=cp.id) AS current_due_at
    FROM book_copies cp JOIN books b ON b.id=cp.book_id WHERE cp.id=? AND cp.deleted_at IS NULL`, [id]);
    if (!copy) { fail(res, 404, 'Ejemplar no encontrado.'); return; }
    ok(res, copy);
}));
circulationRouter.get('/copies/:id/movements', requirePermission('copies.view'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    ok(res, { items: await rows(`SELECT m.id,m.movement_type,m.previous_status,m.new_status,m.notes,m.moved_at,m.loan_detail_id,CONCAT(a.first_name,' ',a.last_name) AS administrator FROM copy_movements m LEFT JOIN administrators a ON a.id=m.administrator_id WHERE m.copy_id=? ORDER BY m.moved_at DESC,m.id DESC LIMIT 200`, [id]) });
}));
circulationRouter.patch('/copies/:id', requirePermission('copies.manage'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const empty = (v: unknown): unknown => (typeof v === 'string' && v.trim() === '' ? null : v);
    const b = z.object({ copyCode: z.string().trim().min(1).max(80), acquisitionDate: z.preprocess(empty, z.string().date().nullable().optional()), acquisitionPrice: z.preprocess(empty, z.number().nonnegative().nullable().optional()), conditionNotes: z.preprocess(empty, z.string().max(5000).nullable().optional()) }).partial().parse(req.body);
    const [before] = await rows('SELECT copy_code,acquisition_date,acquisition_price,condition_notes FROM book_copies WHERE id=? AND deleted_at IS NULL', [id]);
    if (!before) { fail(res, 404, 'Ejemplar no encontrado.'); return; }
    const columns: Record<string, string> = { copyCode: 'copy_code', acquisitionDate: 'acquisition_date', acquisitionPrice: 'acquisition_price', conditionNotes: 'condition_notes' };
    const entries = Object.entries(b).filter(([k, v]) => columns[k] && v !== undefined);
    if (!entries.length) { fail(res, 400, 'No hay campos para actualizar.'); return; }
    await run(`UPDATE book_copies SET ${entries.map(([k]) => `${columns[k]}=?`).join(',')},updated_at=NOW() WHERE id=?`, [...entries.map(([, v]) => v ?? null), id]);
    await audit(req, 'copies.update', 'book_copy', id, before, b);
    ok(res, { id });
}));
circulationRouter.post('/copies', requirePermission('copies.manage'), asyncHandler(async (req, res) => { const b = z.object({ bookId: z.number().int().positive(), copyCode: z.string().trim().min(1).max(80), acquisitionDate: z.string().date().nullable().optional(), acquisitionPrice: z.number().nonnegative().nullable().optional(), conditionNotes: z.string().max(5000).nullable().optional() }).parse(req.body); const c = await mysqlPool.getConnection(); let id = 0; try { await c.beginTransaction(); const [bookRows] = await c.execute("SELECT id FROM books WHERE id=? AND status='active' AND deleted_at IS NULL FOR UPDATE", [b.bookId]); if (!(bookRows as unknown[]).length) { await c.rollback(); fail(res, 404, 'Libro no encontrado o inactivo.'); return; } const [r] = await c.execute('INSERT INTO book_copies(book_id,copy_code,acquisition_date,acquisition_price,condition_notes) VALUES(?,?,?,?,?)', [b.bookId, b.copyCode, b.acquisitionDate ?? null, b.acquisitionPrice ?? null, b.conditionNotes ?? null]); id = (r as { insertId: number }).insertId; await c.execute(`INSERT INTO copy_movements(copy_id,administrator_id,movement_type,previous_status,new_status,notes,moved_at) VALUES(?,?,'registered',NULL,'available','Alta de ejemplar',NOW())`, [id, req.session.administrator!.id]); await c.commit(); } catch (e) { await c.rollback(); throw e; } finally { c.release(); } await audit(req, 'copies.create', 'book_copy', id, null, b); ok(res, { id }, 201); }));
circulationRouter.patch('/copies/:id/status', requirePermission('copies.manage'), asyncHandler(async (req, res) => { const id = positiveId(req.params.id); const status = z.enum(['available', 'damaged', 'lost', 'maintenance']).parse(req.body.status); if (!id) { fail(res, 400, 'Identificador inválido.'); return; } const c = await mysqlPool.getConnection(); try { await c.beginTransaction(); const [found] = read(await c.execute('SELECT status FROM book_copies WHERE id=? AND deleted_at IS NULL FOR UPDATE', [id])); if (!found) { await c.rollback(); fail(res, 404, 'Ejemplar no encontrado.'); return; } if (found.status === 'on_loan') { await c.rollback(); fail(res, 409, 'No puedes cambiar el estado de un ejemplar prestado.'); return; } await c.execute('UPDATE book_copies SET status=?,updated_at=NOW() WHERE id=?', [status, id]); await c.execute(`INSERT INTO copy_movements(copy_id,administrator_id,movement_type,previous_status,new_status,moved_at) VALUES(?,?,'status_adjustment',?,?,NOW())`, [id, req.session.administrator!.id, found.status, status]); await c.commit(); } catch (e) { await c.rollback(); throw e; } finally { c.release(); } await audit(req, 'copies.status', 'book_copy', id, null, { status }); ok(res, { id, status }); }));

circulationRouter.get('/loans', requirePermission('loans.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query);
    const search = searchText(req.query.search);
    const status = String(req.query.status ?? '');
    const clientId = positiveId(req.query.clientId);
    const from = dateParam(req.query.from); const to = dateParam(req.query.to);
    const where = new Where();
    if (search) where.add(`(l.loan_number LIKE ? OR CONCAT(c.first_name,' ',c.last_name) LIKE ? OR EXISTS (SELECT 1 FROM loan_details d JOIN book_copies k ON k.id=d.copy_id JOIN books bk ON bk.id=k.book_id WHERE d.loan_id=l.id AND (bk.title LIKE ? OR k.copy_code LIKE ?)))`, like(search), like(search), like(search), like(search));
    if (['active', 'partially_returned', 'returned', 'cancelled'].includes(status)) where.add('l.status=?', status);
    if (status === 'overdue') where.add(`EXISTS (SELECT 1 FROM loan_details d WHERE d.loan_id=l.id AND d.status='active' AND d.due_at<NOW())`);
    if (clientId) where.add('l.client_id=?', clientId);
    if (from) where.add('l.loan_date>=?', `${from} 00:00:00`);
    if (to) where.add('l.loan_date<=?', `${to} 23:59:59`);
    const [total] = await rows(`SELECT COUNT(*) AS total FROM loans l JOIN clients c ON c.id=l.client_id WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT l.id,l.loan_number,l.loan_date,l.status,l.notes,c.id AS client_id,c.first_name,c.last_name,
      (SELECT COUNT(*) FROM loan_details d WHERE d.loan_id=l.id) AS total_copies,
      (SELECT COUNT(*) FROM loan_details d WHERE d.loan_id=l.id AND d.status='active') AS active_copies,
      (SELECT MIN(d.due_at) FROM loan_details d WHERE d.loan_id=l.id AND d.status='active') AS next_due_at,
      (SELECT COUNT(*) FROM loan_details d WHERE d.loan_id=l.id AND d.status='active' AND d.due_at<NOW()) AS overdue_copies
    FROM loans l JOIN clients c ON c.id=l.client_id WHERE ${where.sql} ORDER BY l.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    okPage(res, data, Number(total?.total ?? 0), params);
}));
// Ejemplares pendientes de devolución (préstamos activos) con retraso y multa estimada.
circulationRouter.get('/loans/pending-returns', requirePermission('returns.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query);
    const search = searchText(req.query.search);
    const onlyOverdue = String(req.query.overdue ?? '') === '1';
    const where = new Where().add(`ld.status='active'`);
    if (search) where.add(`(l.loan_number LIKE ? OR CONCAT(c.first_name,' ',c.last_name) LIKE ? OR b.title LIKE ? OR cp.copy_code LIKE ?)`, like(search), like(search), like(search), like(search));
    if (onlyOverdue) where.add('ld.due_at<NOW()');
    const [total] = await rows(`SELECT COUNT(*) AS total FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT ld.id AS loan_detail_id,l.id AS loan_id,l.loan_number,l.loan_date,ld.due_at,c.id AS client_id,c.first_name,c.last_name,cp.id AS copy_id,cp.copy_code,b.title,
      GREATEST(0,CEIL(TIMESTAMPDIFF(SECOND,ld.due_at,NOW())/86400)) AS days_late
    FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id
    WHERE ${where.sql} ORDER BY ld.due_at ASC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    const grace = Number(await setting('fine_grace_days', 0)); const daily = Number(await setting('fine_daily_rate', 5)); const cap = Number(await setting('fine_max_amount', 500)); const enabled = Boolean(await setting('fine_enabled', true));
    const items = data.map((r) => { const late = Math.max(0, Number(r.days_late) - grace); return { ...r, days_late: Number(r.days_late), estimated_fine: enabled ? Math.min(cap, Math.round(late * daily * 100) / 100) : 0 }; });
    okPage(res, items, Number(total?.total ?? 0), params);
}));
circulationRouter.get('/loans/:id', requirePermission('loans.view'), asyncHandler(async (req, res) => { const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; } const [loan] = await rows('SELECT l.*,c.first_name,c.last_name,c.email,c.phone FROM loans l JOIN clients c ON c.id=l.client_id WHERE l.id=?', [id]); if (!loan) { fail(res, 404, 'Préstamo no encontrado.'); return; } const details = await rows(`SELECT ld.*,cp.copy_code,b.title,r.returned_at,r.copy_condition,r.observations,(ld.status='active' AND ld.due_at<NOW()) AS is_overdue,f.id AS fine_id,f.amount AS fine_amount,f.status AS fine_status FROM loan_details ld JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id LEFT JOIN returns r ON r.loan_detail_id=ld.id LEFT JOIN fines f ON f.loan_detail_id=ld.id WHERE ld.loan_id=? ORDER BY ld.id`, [id]); ok(res, { ...loan, items: details }); }));
circulationRouter.post('/loans', requirePermission('loans.create'), asyncHandler(async (req, res) => { const b = z.object({ clientId: z.number().int().positive(), copyIds: z.array(z.number().int().positive()).min(1).max(20), dueAt: z.string().datetime().optional(), notes: z.string().max(5000).nullable().optional() }).refine(x => new Set(x.copyIds).size === x.copyIds.length, { message: 'No repitas ejemplares.', path: ['copyIds'] }).parse(req.body); const c = await mysqlPool.getConnection(); let loanId = 0; let loanNumber = ''; try { await c.beginTransaction(); const [clients] = read(await c.execute('SELECT id,status FROM clients WHERE id=? AND deleted_at IS NULL FOR UPDATE', [b.clientId])); if (!clients || clients.status !== 'active') { await c.rollback(); fail(res, 409, 'El cliente no existe o no está activo.'); return; } const [counts] = read(await c.execute(`SELECT COUNT(*) AS total FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=? AND ld.status='active'`, [b.clientId])); const max = Number(await setting('max_active_loans_per_client', 5)); if (Number(counts?.total ?? 0) + b.copyIds.length > max) { await c.rollback(); fail(res, 409, `El cliente superaría el límite de ${max} ejemplares activos.`); return; } const placeholders = b.copyIds.map(() => '?').join(','); const copies = read(await c.execute(`SELECT id,status FROM book_copies WHERE id IN (${placeholders}) AND deleted_at IS NULL FOR UPDATE`, b.copyIds)); if (copies.length !== b.copyIds.length || copies.some((x: any) => x.status !== 'available')) { await c.rollback(); fail(res, 409, 'Uno o más ejemplares no están disponibles.'); return; } const duration = Number(await setting('loan_duration_days', 14)); const due = b.dueAt ? new Date(b.dueAt) : new Date(Date.now() + duration * 86400000); if (due.getTime() <= Date.now()) { await c.rollback(); fail(res, 400, 'La fecha de vencimiento debe ser futura.'); return; } loanNumber = `PRE-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${Date.now().toString()}`; const [lr] = await c.execute('INSERT INTO loans(loan_number,client_id,created_by,loan_date,status,notes) VALUES(?,?,?,NOW(),\'active\',?)', [loanNumber, b.clientId, req.session.administrator!.id, b.notes ?? null]); loanId = (lr as { insertId: number }).insertId; for (const copyId of b.copyIds) { const [dr] = await c.execute('INSERT INTO loan_details(loan_id,copy_id,due_at,status) VALUES(?,?,?,\'active\')', [loanId, copyId, due]); const detailId = (dr as { insertId: number }).insertId; await c.execute('INSERT INTO active_copy_loans(copy_id,loan_detail_id) VALUES(?,?)', [copyId, detailId]); await c.execute("UPDATE book_copies SET status='on_loan',updated_at=NOW() WHERE id=?", [copyId]); await c.execute(`INSERT INTO copy_movements(copy_id,loan_detail_id,administrator_id,movement_type,previous_status,new_status,moved_at) VALUES(?,?,?,'loaned','available','on_loan',NOW())`, [copyId, detailId, req.session.administrator!.id]); } await c.commit(); } catch (e) { await c.rollback(); throw e; } finally { c.release(); } await audit(req, 'loans.create', 'loan', loanId, null, { loanNumber, clientId: b.clientId, copyIds: b.copyIds }); ok(res, { id: loanId, loanNumber }, 201); }));

circulationRouter.post('/loans/:id/cancel', requirePermission('loans.cancel'), asyncHandler(async (req, res) => { const loanId = positiveId(req.params.id); if (!loanId) { fail(res, 400, 'Identificador inválido.'); return; } const c = await mysqlPool.getConnection(); try { await c.beginTransaction(); const [loan] = read(await c.execute('SELECT id,status FROM loans WHERE id=? FOR UPDATE', [loanId])); if (!loan || !['active', 'partially_returned'].includes(String(loan.status))) { await c.rollback(); fail(res, 409, 'El préstamo no existe o no se puede cancelar.'); return; } const details = read(await c.execute("SELECT id,copy_id FROM loan_details WHERE loan_id=? AND status='active' FOR UPDATE", [loanId])); for (const detail of details) { await c.execute('DELETE FROM active_copy_loans WHERE copy_id=?', [detail.copy_id]); await c.execute("UPDATE loan_details SET status='cancelled',updated_at=NOW() WHERE id=?", [detail.id]); await c.execute("UPDATE book_copies SET status='available',updated_at=NOW() WHERE id=? AND status='on_loan'", [detail.copy_id]); await c.execute(`INSERT INTO copy_movements(copy_id,loan_detail_id,administrator_id,movement_type,previous_status,new_status,notes,moved_at) VALUES(?,?,?,'status_adjustment','on_loan','available','Cancelación de préstamo',NOW())`, [detail.copy_id, detail.id, req.session.administrator!.id]); } await c.execute("UPDATE loans SET status='cancelled',updated_at=NOW() WHERE id=?", [loanId]); await c.commit(); } catch (e) { await c.rollback(); throw e; } finally { c.release(); } await audit(req, 'loans.cancel', 'loan', loanId); ok(res, { id: loanId, status: 'cancelled' }); }));
circulationRouter.get('/returns', requirePermission('returns.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query);
    const search = searchText(req.query.search);
    const condition = String(req.query.condition ?? '');
    const from = dateParam(req.query.from); const to = dateParam(req.query.to);
    const where = new Where();
    if (search) where.add(`(l.loan_number LIKE ? OR b.title LIKE ? OR cp.copy_code LIKE ? OR CONCAT(c.first_name,' ',c.last_name) LIKE ?)`, like(search), like(search), like(search), like(search));
    if (['good', 'damaged', 'lost'].includes(condition)) where.add('r.copy_condition=?', condition);
    if (from) where.add('r.returned_at>=?', `${from} 00:00:00`);
    if (to) where.add('r.returned_at<=?', `${to} 23:59:59`);
    const base = 'FROM returns r JOIN loan_details ld ON ld.id=r.loan_detail_id JOIN loans l ON l.id=ld.loan_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id JOIN clients c ON c.id=l.client_id LEFT JOIN administrators a ON a.id=r.received_by LEFT JOIN fines f ON f.loan_detail_id=ld.id';
    const [total] = await rows(`SELECT COUNT(*) AS total ${base} WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT r.id,r.returned_at,r.copy_condition,r.observations,l.id AS loan_id,l.loan_number,ld.id AS loan_detail_id,ld.due_at,cp.copy_code,b.title,c.first_name,c.last_name,
      CONCAT(a.first_name,' ',a.last_name) AS received_by_name,f.id AS fine_id,f.amount AS fine_amount,f.status AS fine_status,
      GREATEST(0,CEIL(TIMESTAMPDIFF(SECOND,ld.due_at,r.returned_at)/86400)) AS days_late
    ${base} WHERE ${where.sql} ORDER BY r.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    okPage(res, data, Number(total?.total ?? 0), params);
}));
circulationRouter.post('/loans/:id/returns', requirePermission('returns.create'), asyncHandler(async (req, res) => {
    const loanId = positiveId(req.params.id); const b = z.object({ loanDetailId: z.number().int().positive(), copyCondition: z.enum(['good', 'damaged', 'lost']).default('good'), observations: z.string().max(5000).nullable().optional(), returnedAt: z.string().datetime().optional() }).parse(req.body); if (!loanId) { fail(res, 400, 'Identificador inválido.'); return; } const c = await mysqlPool.getConnection(); let fineAmount = 0; let returnId = 0; try {
        await c.beginTransaction(); const [detail] = read(await c.execute(`SELECT ld.id,ld.copy_id,ld.due_at,ld.status,cp.status AS copy_status FROM loan_details ld JOIN book_copies cp ON cp.id=ld.copy_id WHERE ld.id=? AND ld.loan_id=? FOR UPDATE`, [b.loanDetailId, loanId])); if (!detail) { await c.rollback(); fail(res, 404, 'Detalle de préstamo no encontrado.'); return; } if (detail.status !== 'active') { await c.rollback(); fail(res, 409, 'Este ejemplar ya fue devuelto o no está activo.'); return; } const returnedAt = b.returnedAt ? new Date(b.returnedAt) : new Date(); const dueAt = new Date(detail.due_at); const grace = Number(await setting('fine_grace_days', 0)); const daily = Number(await setting('fine_daily_rate', 5)); const cap = Number(await setting('fine_max_amount', 500)); const enabled = Boolean(await setting('fine_enabled', true)); const lateDays = Math.max(0, Math.ceil((returnedAt.getTime() - dueAt.getTime()) / 86400000) - grace); fineAmount = enabled ? Math.min(cap, Math.round(lateDays * daily * 100) / 100) : 0;
        const [rr] = await c.execute('INSERT INTO returns(loan_detail_id,received_by,returned_at,copy_condition,observations) VALUES(?,?,?,?,?)', [b.loanDetailId, req.session.administrator!.id, returnedAt, b.copyCondition, b.observations ?? null]); returnId = (rr as { insertId: number }).insertId; await c.execute("UPDATE loan_details SET status='returned',returned_at=?,updated_at=NOW() WHERE id=?", [returnedAt, b.loanDetailId]); await c.execute('DELETE FROM active_copy_loans WHERE copy_id=?', [detail.copy_id]); const newStatus = b.copyCondition === 'good' ? 'available' : b.copyCondition === 'damaged' ? 'damaged' : 'lost'; await c.execute('UPDATE book_copies SET status=?,updated_at=NOW() WHERE id=?', [newStatus, detail.copy_id]); await c.execute(`INSERT INTO copy_movements(copy_id,loan_detail_id,administrator_id,movement_type,previous_status,new_status,notes,moved_at) VALUES(?,?,?,'returned','on_loan',?,?,NOW())`, [detail.copy_id, b.loanDetailId, req.session.administrator!.id, newStatus, b.observations ?? null]); if (fineAmount > 0) { await c.execute(`INSERT INTO fines(loan_detail_id,amount,daily_rate_snapshot,grace_days_snapshot,days_overdue,calculated_through,status) VALUES(?,?,?,?,?,?,'pending')`, [b.loanDetailId, fineAmount, daily, grace, lateDays, returnedAt]); } const [remaining] = read(await c.execute("SELECT COUNT(*) AS total FROM loan_details WHERE loan_id=? AND status='active'", [loanId])); await c.execute('UPDATE loans SET status=?,updated_at=NOW() WHERE id=?', [Number(remaining?.total ?? 0) === 0 ? 'returned' : 'partially_returned', loanId]); await c.commit();
    } catch (e) { await c.rollback(); throw e; } finally { c.release(); } await audit(req, 'returns.create', 'return', returnId, null, { loanId, loanDetailId: b.loanDetailId, fineAmount }); ok(res, { returnId, fineAmount, currency: 'MXN' }, 201);
}));

circulationRouter.get('/fines', requirePermission('fines.view'), asyncHandler(async (req, res) => {
    const params = listParams(req.query);
    const search = searchText(req.query.search);
    const status = String(req.query.status ?? '');
    const where = new Where();
    if (search) where.add(`(l.loan_number LIKE ? OR CONCAT(c.first_name,' ',c.last_name) LIKE ? OR b.title LIKE ?)`, like(search), like(search), like(search));
    if (['pending', 'partially_paid', 'paid', 'waived'].includes(status)) where.add('f.status=?', status);
    const base = 'FROM fines f JOIN loan_details ld ON ld.id=f.loan_detail_id JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id';
    const [total] = await rows(`SELECT COUNT(*) AS total ${base} WHERE ${where.sql}`, where.params as never[]);
    const data = await rows(`SELECT f.id,f.amount,f.days_overdue,f.status,f.created_at,ld.loan_id,l.loan_number,c.first_name,c.last_name,cp.copy_code,b.title,
      COALESCE((SELECT SUM(fp.amount) FROM fine_payments fp WHERE fp.fine_id=f.id),0) AS paid_amount,
      f.amount-COALESCE((SELECT SUM(fp.amount) FROM fine_payments fp WHERE fp.fine_id=f.id),0) AS balance
    ${base} WHERE ${where.sql} ORDER BY f.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
    okPage(res, data, Number(total?.total ?? 0), params);
}));
circulationRouter.get('/fines/:id', requirePermission('fines.view'), asyncHandler(async (req, res) => {
    const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
    const [fine] = await rows(`SELECT f.id,f.amount,f.daily_rate_snapshot,f.grace_days_snapshot,f.days_overdue,f.calculated_through,f.status,f.waived_at,f.waiver_reason,f.created_at,ld.loan_id,ld.id AS loan_detail_id,ld.due_at,ld.returned_at,l.loan_number,c.id AS client_id,c.first_name,c.last_name,cp.copy_code,b.title,
      CONCAT(w.first_name,' ',w.last_name) AS waived_by_name
    FROM fines f JOIN loan_details ld ON ld.id=f.loan_detail_id JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id LEFT JOIN administrators w ON w.id=f.waived_by WHERE f.id=?`, [id]);
    if (!fine) { fail(res, 404, 'Multa no encontrada.'); return; }
    const payments = await rows(`SELECT fp.id,fp.amount,fp.payment_method,fp.reference,fp.notes,fp.paid_at,CONCAT(a.first_name,' ',a.last_name) AS received_by_name FROM fine_payments fp LEFT JOIN administrators a ON a.id=fp.received_by WHERE fp.fine_id=? ORDER BY fp.id DESC`, [id]);
    const paid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    ok(res, { ...fine, paid_amount: Math.round(paid * 100) / 100, balance: Math.round((Number(fine.amount) - paid) * 100) / 100, payments });
}));
circulationRouter.post('/fines/:id/payments', requirePermission('fines.pay'), asyncHandler(async (req, res) => { const id = positiveId(req.params.id); const b = z.object({ amount: z.number().positive(), paymentMethod: z.enum(['cash', 'card', 'bank_transfer', 'other']), reference: z.string().max(120).nullable().optional(), notes: z.string().max(500).nullable().optional() }).parse(req.body); if (!id) { fail(res, 400, 'Identificador inválido.'); return; } const c = await mysqlPool.getConnection(); let paymentId = 0; try { await c.beginTransaction(); const [fine] = read(await c.execute('SELECT amount,status FROM fines WHERE id=? FOR UPDATE', [id])); if (!fine) { await c.rollback(); fail(res, 404, 'Multa no encontrada.'); return; } if (['paid', 'waived'].includes(fine.status)) { await c.rollback(); fail(res, 409, 'La multa ya está liquidada.'); return; } const [paid] = read(await c.execute('SELECT COALESCE(SUM(amount),0) AS total FROM fine_payments WHERE fine_id=?', [id])); const remaining = Number(fine.amount) - Number(paid?.total ?? 0); if (b.amount > remaining + 0.0001) { await c.rollback(); fail(res, 409, `El pago supera el saldo pendiente (${remaining.toFixed(2)}).`); return; } const [pr] = await c.execute('INSERT INTO fine_payments(fine_id,received_by,amount,payment_method,reference,notes,paid_at) VALUES(?,?,?,?,?,?,NOW())', [id, req.session.administrator!.id, b.amount, b.paymentMethod, b.reference ?? null, b.notes ?? null]); paymentId = (pr as { insertId: number }).insertId; const newStatus = b.amount >= remaining - 0.0001 ? 'paid' : 'partially_paid'; await c.execute('UPDATE fines SET status=?,updated_at=NOW() WHERE id=?', [newStatus, id]); await c.commit(); } catch (e) { await c.rollback(); throw e; } finally { c.release(); } await audit(req, 'fines.payment', 'fine', id, null, { paymentId, ...b }); ok(res, { paymentId }, 201); }));
circulationRouter.post('/fines/:id/waive', requirePermission('fines.waive'), asyncHandler(async (req, res) => { const id = positiveId(req.params.id); const reason = z.string().trim().min(5).max(500).parse(req.body.reason); if (!id) { fail(res, 400, 'Identificador inválido.'); return; } const result = await run("UPDATE fines SET status='waived',waived_by=?,waived_at=NOW(),waiver_reason=?,updated_at=NOW() WHERE id=? AND status IN ('pending','partially_paid')", [req.session.administrator!.id, reason, id]); if (!result.affectedRows) { fail(res, 409, 'No se encontró una multa pendiente o parcialmente pagada.'); return; } await audit(req, 'fines.waive', 'fine', id, null, { reason }); ok(res, { id, status: 'waived' }); }));
