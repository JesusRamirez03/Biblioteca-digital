import { Router, type Request } from 'express';
import { requireAuth, requirePermission } from './auth.middleware.js';
import { asyncHandler, audit, dateParam, fail, ok, rows } from './http.js';

export const statisticsRouter = Router();
statisticsRouter.use(requireAuth);

const n = (value: unknown): number => Number(value ?? 0);
const fmt = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Rango de fechas de la consulta; por defecto, los últimos 30 días. */
function range(req: Request): { from: string; to: string; start: string; end: string } {
  const today = new Date();
  const past = new Date(); past.setDate(past.getDate() - 29);
  let from = dateParam(req.query.from) ?? fmt(past);
  let to = dateParam(req.query.to) ?? fmt(today);
  if (from > to) [from, to] = [to, from];
  return { from, to, start: `${from} 00:00:00`, end: `${to} 23:59:59` };
}

const GROUP_FORMATS: Record<string, string> = { day: '%Y-%m-%d', week: '%x-W%v', month: '%Y-%m' };

statisticsRouter.get('/summary', requirePermission('statistics.view'), asyncHandler(async (req, res) => {
  const r = range(req);
  const group = GROUP_FORMATS[String(req.query.group ?? 'day')] ? String(req.query.group ?? 'day') : 'day';
  const format = GROUP_FORMATS[group]!;
  const [books] = await rows('SELECT COUNT(*) AS total FROM books WHERE deleted_at IS NULL');
  const copiesByStatus = await rows('SELECT status,COUNT(*) AS total FROM book_copies WHERE deleted_at IS NULL GROUP BY status');
  const [clients] = await rows(`SELECT COUNT(*) AS total,COALESCE(SUM(status='active'),0) AS active FROM clients WHERE deleted_at IS NULL`);
  const [current] = await rows(`SELECT (SELECT COUNT(*) FROM loans WHERE status IN ('active','partially_returned')) AS active_loans,(SELECT COUNT(*) FROM loan_details WHERE status='active' AND due_at<NOW()) AS overdue_copies`);
  const [loansRange] = await rows(`SELECT COUNT(*) AS total FROM loans WHERE status<>'cancelled' AND loan_date BETWEEN ? AND ?`, [r.start, r.end]);
  const [returnsRange] = await rows('SELECT COUNT(*) AS total FROM returns WHERE returned_at BETWEEN ? AND ?', [r.start, r.end]);
  const [fines] = await rows(`SELECT (SELECT COALESCE(SUM(amount),0) FROM fines WHERE created_at BETWEEN ? AND ?) AS charged,(SELECT COALESCE(SUM(amount),0) FROM fine_payments WHERE paid_at BETWEEN ? AND ?) AS collected`, [r.start, r.end, r.start, r.end]);
  const loansBy = await rows(`SELECT DATE_FORMAT(loan_date,'${format}') AS period,COUNT(*) AS total FROM loans WHERE status<>'cancelled' AND loan_date BETWEEN ? AND ? GROUP BY period`, [r.start, r.end]);
  const returnsBy = await rows(`SELECT DATE_FORMAT(returned_at,'${format}') AS period,COUNT(*) AS total FROM returns WHERE returned_at BETWEEN ? AND ? GROUP BY period`, [r.start, r.end]);
  const periods = [...new Set([...loansBy.map((x) => String(x.period)), ...returnsBy.map((x) => String(x.period))])].sort();
  const byPeriod = periods.map((period) => ({ period, loans: n(loansBy.find((x) => x.period === period)?.total), returns: n(returnsBy.find((x) => x.period === period)?.total) }));
  const topBooks = await rows(`SELECT b.id,b.title,COUNT(*) AS loans FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? GROUP BY b.id,b.title ORDER BY loans DESC,b.title LIMIT 10`, [r.start, r.end]);
  const topClients = await rows(`SELECT c.id,CONCAT(c.first_name,' ',c.last_name) AS name,COUNT(*) AS loans FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? GROUP BY c.id,name ORDER BY loans DESC,name LIMIT 10`, [r.start, r.end]);
  const byCategory = await rows(`SELECT COALESCE(cat.name,'Sin categoría') AS category,COUNT(*) AS loans FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id LEFT JOIN categories cat ON cat.id=b.category_id WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? GROUP BY category ORDER BY loans DESC LIMIT 10`, [r.start, r.end]);
  const copies = Object.fromEntries(['available', 'on_loan', 'damaged', 'lost', 'maintenance'].map((s) => [s, n(copiesByStatus.find((x) => x.status === s)?.total)]));
  const totalCopies = Object.values(copies).reduce((a, b) => a + b, 0);
  ok(res, {
    range: { from: r.from, to: r.to, group },
    totals: { books: n(books?.total), copies: totalCopies, clients: n(clients?.total), activeClients: n(clients?.active), activeLoans: n(current?.active_loans), overdueCopies: n(current?.overdue_copies) },
    copiesByStatus: copies,
    period: { loans: n(loansRange?.total), returns: n(returnsRange?.total), finesCharged: n(fines?.charged), finesCollected: n(fines?.collected) },
    byPeriod, topBooks, topClients, byCategory
  });
}));

// ----- Exportación CSV -----------------------------------------------------
function csvCell(value: unknown): string {
  let text = value instanceof Date ? value.toISOString().slice(0, 19).replace('T', ' ') : String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // evita inyección de fórmulas en hojas de cálculo
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const REPORTS: Record<string, { file: string; headers: string[]; keys: string[]; sql: string; useRange: boolean }> = {
  loans: {
    file: 'prestamos', useRange: true,
    headers: ['Folio', 'Fecha', 'Cliente', 'Libro', 'Ejemplar', 'Vence', 'Estado'],
    keys: ['loan_number', 'loan_date', 'client', 'title', 'copy_code', 'due_at', 'status'],
    sql: `SELECT l.loan_number,l.loan_date,CONCAT(c.first_name,' ',c.last_name) AS client,b.title,cp.copy_code,ld.due_at,ld.status FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? ORDER BY l.loan_date DESC LIMIT 10000`
  },
  returns: {
    file: 'devoluciones', useRange: true,
    headers: ['Folio', 'Cliente', 'Libro', 'Ejemplar', 'Devuelto', 'Condición', 'Observaciones'],
    keys: ['loan_number', 'client', 'title', 'copy_code', 'returned_at', 'copy_condition', 'observations'],
    sql: `SELECT l.loan_number,CONCAT(c.first_name,' ',c.last_name) AS client,b.title,cp.copy_code,r.returned_at,r.copy_condition,r.observations FROM returns r JOIN loan_details ld ON ld.id=r.loan_detail_id JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE r.returned_at BETWEEN ? AND ? ORDER BY r.returned_at DESC LIMIT 10000`
  },
  'top-books': {
    file: 'libros-mas-solicitados', useRange: true,
    headers: ['Libro', 'ISBN', 'Préstamos'], keys: ['title', 'isbn', 'loans'],
    sql: `SELECT b.title,b.isbn,COUNT(*) AS loans FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? GROUP BY b.id,b.title,b.isbn ORDER BY loans DESC,b.title LIMIT 1000`
  },
  'top-clients': {
    file: 'clientes-mas-activos', useRange: true,
    headers: ['Cliente', 'Correo', 'Préstamos'], keys: ['name', 'email', 'loans'],
    sql: `SELECT CONCAT(c.first_name,' ',c.last_name) AS name,c.email,COUNT(*) AS loans FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? GROUP BY c.id,name,c.email ORDER BY loans DESC,name LIMIT 1000`
  },
  overdue: {
    file: 'vencidos', useRange: false,
    headers: ['Folio', 'Cliente', 'Teléfono', 'Libro', 'Ejemplar', 'Vencía', 'Días de retraso'],
    keys: ['loan_number', 'client', 'phone', 'title', 'copy_code', 'due_at', 'days_late'],
    sql: `SELECT l.loan_number,CONCAT(c.first_name,' ',c.last_name) AS client,c.phone,b.title,cp.copy_code,ld.due_at,GREATEST(0,CEIL(TIMESTAMPDIFF(SECOND,ld.due_at,NOW())/86400)) AS days_late FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE ld.status='active' AND ld.due_at<NOW() ORDER BY ld.due_at LIMIT 10000`
  },
  inventory: {
    file: 'inventario', useRange: false,
    headers: ['Libro', 'ISBN', 'Ejemplares', 'Disponibles', 'Prestados', 'Dañados', 'Perdidos', 'Mantenimiento'],
    keys: ['title', 'isbn', 'copies', 'available', 'on_loan', 'damaged', 'lost', 'maintenance'],
    sql: `SELECT b.title,b.isbn,COUNT(cp.id) AS copies,COALESCE(SUM(cp.status='available'),0) AS available,COALESCE(SUM(cp.status='on_loan'),0) AS on_loan,COALESCE(SUM(cp.status='damaged'),0) AS damaged,COALESCE(SUM(cp.status='lost'),0) AS lost,COALESCE(SUM(cp.status='maintenance'),0) AS maintenance FROM books b LEFT JOIN book_copies cp ON cp.book_id=b.id AND cp.deleted_at IS NULL WHERE b.deleted_at IS NULL GROUP BY b.id,b.title,b.isbn ORDER BY b.title LIMIT 10000`
  }
};

statisticsRouter.get('/export', requirePermission('statistics.view'), asyncHandler(async (req, res) => {
  const report = REPORTS[String(req.query.report ?? '')];
  if (!report) { fail(res, 400, 'Tipo de reporte no válido.'); return; }
  const r = range(req);
  const data = await rows(report.sql, report.useRange ? [r.start, r.end] : []);
  const lines = [report.headers.map(csvCell).join(','), ...data.map((row) => report.keys.map((k) => csvCell(row[k])).join(','))];
  await audit(req, 'statistics.export', 'report', String(req.query.report), null, { from: r.from, to: r.to, rows: data.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${report.file}-${r.from}_${r.to}.csv"`);
  res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
}));
