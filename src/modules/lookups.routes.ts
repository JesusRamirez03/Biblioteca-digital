import { Router } from 'express';
import { requireAnyPermission, requireAuth } from './auth.middleware.js';
import { asyncHandler, like, ok, positiveId, rows, searchText } from './http.js';

/** Búsquedas ligeras para los selectores de los formularios (/api/v1/lookups/...). Máx. 20 resultados. */
export const lookupsRouter = Router();
lookupsRouter.use(requireAuth);

lookupsRouter.get('/clients', requireAnyPermission('loans.create', 'clients.view'), asyncHandler(async (req, res) => {
  const search = searchText(req.query.search);
  const id = positiveId(req.query.id);
  const data = await rows(`SELECT c.id,CONCAT(c.first_name,' ',c.last_name) AS name,c.email,c.phone,c.status,
      (SELECT COUNT(*) FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=c.id AND ld.status='active') AS active_loans,
      (SELECT COUNT(*) FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=c.id AND ld.status='active' AND ld.due_at<NOW()) AS overdue_loans
    FROM clients c WHERE c.deleted_at IS NULL ${id ? 'AND c.id=?' : search ? `AND (CONCAT(c.first_name,' ',c.last_name) LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)` : ''}
    ORDER BY c.first_name,c.last_name LIMIT 20`, id ? [id] : search ? [like(search), like(search), like(search)] : []);
  ok(res, { items: data });
}));

lookupsRouter.get('/copies/available', requireAnyPermission('loans.create', 'copies.view'), asyncHandler(async (req, res) => {
  const search = searchText(req.query.search);
  const data = await rows(`SELECT cp.id,cp.copy_code,b.id AS book_id,b.title,b.isbn FROM book_copies cp JOIN books b ON b.id=cp.book_id
    WHERE cp.deleted_at IS NULL AND cp.status='available' AND b.deleted_at IS NULL AND b.status='active'
    ${search ? 'AND (cp.copy_code LIKE ? OR b.title LIKE ? OR b.isbn LIKE ?)' : ''} ORDER BY b.title,cp.copy_code LIMIT 20`, search ? [like(search), like(search), like(search)] : []);
  ok(res, { items: data });
}));

lookupsRouter.get('/books', requireAnyPermission('books.view', 'copies.manage', 'copies.view'), asyncHandler(async (req, res) => {
  const search = searchText(req.query.search);
  const id = positiveId(req.query.id);
  const data = await rows(`SELECT id,title,isbn FROM books WHERE deleted_at IS NULL ${id ? 'AND id=?' : search ? 'AND (title LIKE ? OR isbn LIKE ?)' : ''} ORDER BY title LIMIT 20`, id ? [id] : search ? [like(search), like(search)] : []);
  ok(res, { items: data });
}));

lookupsRouter.get('/authors', requireAnyPermission('books.view', 'books.create', 'books.update', 'authors.manage'), asyncHandler(async (req, res) => {
  const search = searchText(req.query.search);
  const id = positiveId(req.query.id);
  const data = await rows(`SELECT id,CONCAT(first_name,' ',last_name) AS name FROM authors ${id ? 'WHERE id=?' : search ? `WHERE CONCAT(first_name,' ',last_name) LIKE ?` : ''} ORDER BY last_name,first_name LIMIT 20`, id ? [id] : search ? [like(search)] : []);
  ok(res, { items: data });
}));

lookupsRouter.get('/categories', requireAnyPermission('books.view', 'books.create', 'books.update', 'categories.manage'), asyncHandler(async (_req, res) => {
  ok(res, { items: await rows('SELECT id,name FROM categories WHERE is_active=1 AND deleted_at IS NULL ORDER BY name LIMIT 200') });
}));

lookupsRouter.get('/roles', requireAnyPermission('administrators.view', 'administrators.create', 'administrators.update', 'roles.manage'), asyncHandler(async (_req, res) => {
  ok(res, { items: await rows('SELECT id,code,name FROM roles WHERE is_active=1 ORDER BY name') });
}));

lookupsRouter.get('/loan-settings', requireAnyPermission('loans.create'), asyncHandler(async (_req, res) => {
  const data = await rows(`SELECT setting_key,setting_value FROM library_settings WHERE setting_key IN ('loan_duration_days','max_active_loans_per_client')`);
  const map = Object.fromEntries(data.map((r) => [String(r.setting_key), r.setting_value]));
  ok(res, { loanDurationDays: Number(map.loan_duration_days ?? 14), maxActiveLoans: Number(map.max_active_loans_per_client ?? 5) });
}));
