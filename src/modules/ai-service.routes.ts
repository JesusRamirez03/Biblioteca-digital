
import { Router, type Response } from 'express';
import { z } from 'zod';
import { n8nConfig } from '../config/n8n.js';
import { fetchPermissions } from './auth.middleware.js';
import {
  ActionRejected,
  getActionDefinition,
  actionRegistry,
  payloadHash
} from './ai-actions.js';
import { requireServiceAuth } from './ai-delegation.js';
import {
  asyncHandler,
  fail,
  like,
  ok,
  okPage,
  positiveId,
  rows,
  run,
  searchText
} from './http.js';

export const aiServiceRouter = Router();

aiServiceRouter.use(requireServiceAuth);

/**
 * Comprueba que:
 * 1. El administrador delegado siga activo.
 * 2. Mantenga el permiso ai.use.
 * 3. Tenga el permiso específico solicitado.
 * 4. La conversación siga activa y le pertenezca.
 */
async function authorizeDelegatedRequest(
  res: Response,
  requiredPermission: string
): Promise<boolean> {
  const delegation = res.locals.aiDelegation!;

  const permissions = await fetchPermissions(delegation.administratorId);

  if (!permissions || !permissions.includes('ai.use')) {
    fail(res, 403, 'El administrador no puede utilizar el asistente.');
    return false;
  }

  if (!permissions.includes(requiredPermission)) {
    fail(
      res,
      403,
      `El administrador no tiene permiso para consultar esta información: ${requiredPermission}.`
    );
    return false;
  }

  const [conversation] = await rows(
    `SELECT id
     FROM ai_conversations
     WHERE id = ?
       AND administrator_id = ?
       AND status = 'active'`,
    [delegation.conversationId, delegation.administratorId]
  );

  if (!conversation) {
    fail(res, 404, 'La conversación no existe o está archivada.');
    return false;
  }

  return true;
}

// -----------------------------------------------------------------------------
// Verificación de conexión
// -----------------------------------------------------------------------------

aiServiceRouter.get('/ping', asyncHandler(async (_req, res) => {
  const delegation = res.locals.aiDelegation!;

  const authorized = await authorizeDelegatedRequest(res, 'ai.use');
  if (!authorized) return;

  ok(res, {
    ok: true,
    administratorId: delegation.administratorId,
    conversationId: delegation.conversationId
  });
}));

// -----------------------------------------------------------------------------
// 03. Administración de clientes - consultas
// -----------------------------------------------------------------------------

const clientSearchSchema = z.object({
  search: z.string().trim().max(100).optional().default(''),
  page: z.coerce.number().int().min(1).max(100000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10)
}).strict();

/**
 * GET /api/v1/ai-service/clients
 *
 * Busca clientes por nombre, correo o teléfono.
 * Requiere clients.view.
 */
aiServiceRouter.get('/clients', asyncHandler(async (req, res) => {
  if (!(await authorizeDelegatedRequest(res, 'clients.view'))) return;

  const parsed = clientSearchSchema.safeParse(req.query);

  if (!parsed.success) {
    fail(res, 400, 'Los parámetros de búsqueda de clientes no son válidos.', parsed.error.flatten());
    return;
  }

  const { search, page, limit } = parsed.data;
  const offset = (page - 1) * limit;
  const where: string[] = ['c.deleted_at IS NULL'];
  const params: unknown[] = [];

  if (search) {
    const pattern = like(search);
    where.push(`(
      c.first_name LIKE ?
      OR c.last_name LIKE ?
      OR CONCAT(c.first_name, ' ', c.last_name) LIKE ?
      OR c.email LIKE ?
      OR c.phone LIKE ?
    )`);
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const whereSql = where.join(' AND ');

  const [totalRow] = await rows(
    `SELECT COUNT(*) AS total
     FROM clients c
     WHERE ${whereSql}`,
    params
  );

  const clients = await rows(
    `SELECT
       c.id,
       c.first_name,
       c.last_name,
       c.email,
       c.phone,
       c.status,
       c.created_at,
       (
         SELECT COUNT(*)
         FROM loan_details ld
         JOIN loans l ON l.id = ld.loan_id
         WHERE l.client_id = c.id
           AND ld.status = 'active'
       ) AS active_loans,
       (
         SELECT COUNT(*)
         FROM loan_details ld
         JOIN loans l ON l.id = ld.loan_id
         WHERE l.client_id = c.id
           AND ld.status = 'active'
           AND ld.due_at < NOW()
       ) AS overdue_loans
     FROM clients c
     WHERE ${whereSql}
     ORDER BY c.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params
  );

  okPage(res, clients, Number(totalRow?.total ?? 0), {
    page,
    limit,
    offset
  });
}));

/**
 * GET /api/v1/ai-service/clients/:id
 *
 * Consulta los datos generales y resumen de préstamos de un cliente.
 * Requiere clients.view.
 */
aiServiceRouter.get('/clients/:id', asyncHandler(async (req, res) => {
  if (!(await authorizeDelegatedRequest(res, 'clients.view'))) return;

  const clientId = positiveId(req.params.id);

  if (!clientId) {
    fail(res, 400, 'El identificador del cliente no es válido.');
    return;
  }

  const [client] = await rows(
    `SELECT
       c.id,
       c.first_name,
       c.last_name,
       c.email,
       c.phone,
       c.address,
       c.status,
       c.created_at,
       (
         SELECT COUNT(*)
         FROM loan_details ld
         JOIN loans l ON l.id = ld.loan_id
         WHERE l.client_id = c.id
           AND ld.status = 'active'
       ) AS active_loans,
       (
         SELECT COUNT(*)
         FROM loan_details ld
         JOIN loans l ON l.id = ld.loan_id
         WHERE l.client_id = c.id
           AND ld.status = 'active'
           AND ld.due_at < NOW()
       ) AS overdue_loans,
       (
         SELECT COUNT(*)
         FROM loans l
         WHERE l.client_id = c.id
           AND l.status <> 'cancelled'
       ) AS total_loans
     FROM clients c
     WHERE c.id = ?
       AND c.deleted_at IS NULL
     LIMIT 1`,
    [clientId]
  );

  if (!client) {
    fail(res, 404, 'No se encontró el cliente solicitado.');
    return;
  }

  ok(res, client);
}));

/**
 * GET /api/v1/ai-service/clients/:id/loans
 *
 * Consulta el historial de préstamos de un cliente.
 * scope: all | active | overdue
 * Requiere clients.view.
 */
const clientLoansSchema = z.object({
  scope: z.enum(['all', 'active', 'overdue']).optional().default('all'),
  page: z.coerce.number().int().min(1).max(100000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10)
}).strict();

aiServiceRouter.get('/clients/:id/loans', asyncHandler(async (req, res) => {
  if (!(await authorizeDelegatedRequest(res, 'clients.view'))) return;

  const clientId = positiveId(req.params.id);

  if (!clientId) {
    fail(res, 400, 'El identificador del cliente no es válido.');
    return;
  }

  const parsed = clientLoansSchema.safeParse(req.query);

  if (!parsed.success) {
    fail(res, 400, 'Los parámetros del historial no son válidos.', parsed.error.flatten());
    return;
  }

  const { scope, page, limit } = parsed.data;
  const offset = (page - 1) * limit;

  const conditions = ['l.client_id = ?'];
  const params: unknown[] = [clientId];

  if (scope === 'active') {
    conditions.push("ld.status = 'active'");
  } else if (scope === 'overdue') {
    conditions.push("ld.status = 'active' AND ld.due_at < NOW()");
  }

  const whereSql = conditions.join(' AND ');

  const [totalRow] = await rows(
    `SELECT COUNT(*) AS total
     FROM loan_details ld
     JOIN loans l ON l.id = ld.loan_id
     WHERE ${whereSql}`,
    params
  );

  const loans = await rows(
    `SELECT
       ld.id AS loan_detail_id,
       l.id AS loan_id,
       l.loan_number,
       l.loan_date,
       b.title,
       b.isbn,
       cp.copy_code,
       ld.due_at,
       ld.returned_at,
       CASE
         WHEN ld.status = 'active' AND ld.due_at < NOW() THEN 'overdue'
         ELSE ld.status
       END AS status
     FROM loan_details ld
     JOIN loans l ON l.id = ld.loan_id
     JOIN book_copies cp ON cp.id = ld.copy_id
     JOIN books b ON b.id = cp.book_id
     WHERE ${whereSql}
     ORDER BY ld.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params
  );

  okPage(res, loans, Number(totalRow?.total ?? 0), {
    page,
    limit,
    offset
  });
}));

// -----------------------------------------------------------------------------
// Propuestas de operaciones: todavía no ejecutan cambios en esta ruta.
// La ejecución ocurre únicamente después de la confirmación del administrador.
// -----------------------------------------------------------------------------

const proposeSchema = z.object({
  type: z.string().min(1).max(60),
  payload: z.record(z.string(), z.unknown())
}).strict();

aiServiceRouter.post('/actions/propose', asyncHandler(async (req, res) => {
  const delegation = res.locals.aiDelegation!;
  const body = proposeSchema.parse(req.body);

  const permissions = await fetchPermissions(delegation.administratorId);

  if (!permissions || !permissions.includes('ai.use')) {
    fail(res, 403, 'El administrador no puede usar el asistente.');
    return;
  }

  const [conversation] = await rows(
    `SELECT id
     FROM ai_conversations
     WHERE id = ?
       AND administrator_id = ?
       AND status = 'active'`,
    [delegation.conversationId, delegation.administratorId]
  );

  if (!conversation) {
    fail(res, 404, 'La conversación no existe o está archivada.');
    return;
  }

  const definition = getActionDefinition(body.type);

  if (!definition) {
    fail(
      res,
      400,
      `Tipo de operación no permitido. Tipos válidos: ${Object.keys(actionRegistry).join(', ')}.`
    );
    return;
  }

  if (!permissions.includes(definition.permission)) {
    fail(
      res,
      403,
      `El administrador no tiene permiso para: ${definition.label.toLowerCase()}.`
    );
    return;
  }

  const parsed = definition.schema.safeParse(body.payload);

  if (!parsed.success) {
    fail(res, 400, 'Los datos de la operación no son válidos.', parsed.error.flatten());
    return;
  }

  let preview;

  try {
    preview = await definition.preview(parsed.data);
  } catch (error) {
    if (error instanceof ActionRejected) {
      fail(res, error.status, error.message);
      return;
    }

    throw error;
  }

  const [pending] = await rows(
    `SELECT COUNT(*) AS total
     FROM ai_pending_actions
     WHERE conversation_id = ?
       AND status = 'pending'
       AND expires_at >= NOW()`,
    [delegation.conversationId]
  );

  if (Number(pending?.total ?? 0) >= 5) {
    fail(res, 429, 'Ya hay demasiadas operaciones pendientes de confirmar en esta conversación.');
    return;
  }

  const result = await run(
    `INSERT INTO ai_pending_actions(
       conversation_id,
       administrator_id,
       action_type,
       payload,
       payload_hash,
       summary,
       preview,
       required_permission,
       expires_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
    [
      delegation.conversationId,
      delegation.administratorId,
      definition.type,
      JSON.stringify(parsed.data),
      payloadHash(definition.type, parsed.data),
      preview.summary.slice(0, 500),
      JSON.stringify(preview),
      definition.permission,
      n8nConfig.actionTtlMinutes
    ]
  );

  await run(
    `INSERT INTO audit_logs(
       administrator_id,
       action,
       entity_type,
       entity_id,
       after_data,
       ip_address,
       source,
       created_at
     )
     VALUES (?, 'ai.action.propose', 'ai_pending_action', ?, ?, ?, 'ai', NOW())`,
    [
      delegation.administratorId,
      String(result.insertId),
      JSON.stringify({ type: definition.type, payload: parsed.data }),
      req.ip ?? null
    ]
  );

  const [saved] = await rows(
    'SELECT expires_at FROM ai_pending_actions WHERE id = ?',
    [result.insertId]
  );

  ok(res, {
    actionId: result.insertId,
    type: definition.type,
    status: 'pending',
    summary: preview.summary,
    expiresAt: saved?.expires_at ?? null,
    instruction: 'La operación quedó pendiente. Indica al administrador que la revise y la confirme con el botón de la tarjeta que verá en el chat. No la des por realizada.'
  }, 201);
}));

// -----------------------------------------------------------------------------
// Etapa 9: herramientas delegadas de circulación, vencimientos y reportes.
// Todas son de solo lectura; las mutaciones se preparan en /actions/propose y
// únicamente se ejecutan desde la confirmación autenticada del administrador.
// -----------------------------------------------------------------------------
const toolListSchema = z.object({
  operation: z.string().trim().max(40).optional().default('search_loans'),
  search: z.string().trim().max(100).optional().default(''),
  clientId: z.coerce.number().int().positive().optional(),
  loanId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).max(100000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20)
}).strict();

aiServiceRouter.get('/loans', asyncHandler(async (req, res) => {
  if (!(await authorizeDelegatedRequest(res, 'loans.view'))) return;
  const parsed = toolListSchema.safeParse(req.query);
  if (!parsed.success) { fail(res, 400, 'Parámetros de préstamos no válidos.', parsed.error.flatten()); return; }
  const { operation, search, clientId, loanId, page, limit } = parsed.data;
  const offset = (page - 1) * limit;
  if (operation === 'loan_detail') {
    if (!loanId) { fail(res, 400, 'Se requiere loanId.'); return; }
    const loanRows = await rows(`SELECT l.id,l.loan_number,l.loan_date,l.status,l.notes,CONCAT(c.first_name,' ',c.last_name) AS client,c.email,c.phone,
      ld.id AS loan_detail_id,ld.due_at,ld.returned_at,ld.status AS detail_status,cp.copy_code,b.title,b.isbn
      FROM loans l JOIN clients c ON c.id=l.client_id JOIN loan_details ld ON ld.loan_id=l.id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id
      WHERE l.id=? ORDER BY ld.id`, [loanId]);
    const loan = loanRows[0];
    if (!loan) { fail(res, 404, 'Préstamo no encontrado.'); return; }
    ok(res, { loanNumber: loan.loan_number, client: loan.client, status: loan.status, items: loanRows }); return;
  }
  // La consulta general parte de loans (no de loan_details). Así también aparecen
  // préstamos registrados aunque algún detalle no esté relacionado correctamente.
  const conditions: string[] = ["l.status <> 'cancelled'"];
  const params: unknown[] = [];
  if (clientId) { conditions.push('l.client_id=?'); params.push(clientId); }
  if (search) {
    const p = like(search);
    conditions.push(`(
      l.loan_number LIKE ?
      OR CONCAT(c.first_name,' ',c.last_name) LIKE ?
      OR EXISTS (
        SELECT 1 FROM loan_details sd
        JOIN book_copies scp ON scp.id=sd.copy_id
        JOIN books sb ON sb.id=scp.book_id
        WHERE sd.loan_id=l.id AND (sb.title LIKE ? OR scp.copy_code LIKE ?)
      )
    )`);
    params.push(p, p, p, p);
  }
  if (operation === 'pending_returns') {
    conditions.push(`EXISTS (SELECT 1 FROM loan_details pd WHERE pd.loan_id=l.id AND pd.status='active')`);
  } else if (operation === 'overdue_returns') {
    conditions.push(`EXISTS (SELECT 1 FROM loan_details od WHERE od.loan_id=l.id AND od.status='active' AND od.due_at<NOW())`);
  } else if (operation !== 'search_loans') {
    fail(res, 400, 'Operación de préstamos no reconocida.');
    return;
  }

  const where = conditions.join(' AND ');
  const base = `FROM loans l JOIN clients c ON c.id=l.client_id WHERE ${where}`;
  const [count] = await rows(`SELECT COUNT(*) AS total ${base}`, params);
  const items = await rows(`SELECT
      l.id AS loan_id,
      l.loan_number,
      l.loan_date,
      l.status AS loan_status,
      CONCAT(c.first_name,' ',c.last_name) AS client,
      c.email,
      (SELECT COUNT(*) FROM loan_details d WHERE d.loan_id=l.id AND d.status<>'cancelled') AS total_copies,
      (SELECT COUNT(*) FROM loan_details d WHERE d.loan_id=l.id AND d.status='active') AS active_copies,
      (SELECT MIN(d.due_at) FROM loan_details d WHERE d.loan_id=l.id AND d.status='active') AS due_at,
      (SELECT GROUP_CONCAT(DISTINCT b.title ORDER BY b.title SEPARATOR ', ')
         FROM loan_details d JOIN book_copies cp ON cp.id=d.copy_id JOIN books b ON b.id=cp.book_id
         WHERE d.loan_id=l.id AND d.status<>'cancelled') AS books,
      (SELECT COUNT(*) FROM loan_details d WHERE d.loan_id=l.id AND d.status='active' AND d.due_at<NOW()) AS overdue_copies
    ${base}
    ORDER BY l.loan_date DESC,l.id DESC
    LIMIT ${limit} OFFSET ${offset}`, params);
  okPage(res, items, Number(count?.total ?? 0), { page, limit, offset });
}));

const dueSchema = z.object({
  operation: z.enum(['upcoming', 'overdue', 'summary', 'alerts']).default('upcoming'),
  days: z.coerce.number().int().min(1).max(90).default(7),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10)
}).strict();
aiServiceRouter.get('/due', asyncHandler(async (req, res) => {
  if (!(await authorizeDelegatedRequest(res, 'loans.view'))) return;
  const parsed = dueSchema.safeParse(req.query);
  if (!parsed.success) { fail(res, 400, 'Parámetros de vencimientos no válidos.', parsed.error.flatten()); return; }
  const { operation, days, page, limit } = parsed.data;
  const offset = (page - 1) * limit;
  const dateCondition = operation === 'overdue' ? 'ld.due_at<NOW()' : `ld.due_at>=NOW() AND ld.due_at<=DATE_ADD(NOW(),INTERVAL ${days} DAY)`;
  if (operation === 'summary' || operation === 'alerts') {
    const [summary] = await rows(`SELECT COUNT(*) AS active,COALESCE(SUM(ld.due_at<NOW()),0) AS overdue,
      COALESCE(SUM(ld.due_at>=NOW() AND ld.due_at<=DATE_ADD(NOW(),INTERVAL ${days} DAY)),0) AS upcoming
      FROM loan_details ld WHERE ld.status='active'`);
    ok(res, { ...summary, horizonDays: days }); return;
  }
  const base = `FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE ld.status='active' AND ${dateCondition}`;
  const [count] = await rows(`SELECT COUNT(*) AS total ${base}`);
  const items = await rows(`SELECT ld.id AS loan_detail_id,l.id AS loan_id,l.loan_number,CONCAT(c.first_name,' ',c.last_name) AS client,c.email,c.phone,b.title,cp.copy_code,ld.due_at,
    GREATEST(0,CEIL(TIMESTAMPDIFF(SECOND,ld.due_at,NOW())/86400)) AS days_late ${base} ORDER BY ld.due_at LIMIT ${limit} OFFSET ${offset}`);
  okPage(res, items, Number(count?.total ?? 0), { page, limit, offset });
}));

const reportSchema = z.object({
  operation: z.enum(['overview', 'inventory', 'loans', 'popular_books', 'active_clients', 'movements', 'period']).default('overview'),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  groupBy: z.enum(['day', 'month', 'year']).default('month'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10)
}).strict();
aiServiceRouter.get('/statistics', asyncHandler(async (req, res) => {
  if (!(await authorizeDelegatedRequest(res, 'statistics.view'))) return;
  const parsed = reportSchema.safeParse(req.query);
  if (!parsed.success) { fail(res, 400, 'Parámetros de reportes no válidos.', parsed.error.flatten()); return; }
  const { operation, dateFrom, dateTo, groupBy, page, limit } = parsed.data;
  const offset = (page - 1) * limit;
  const from = dateFrom ?? '2000-01-01'; const to = dateTo ?? new Date().toISOString().slice(0, 10);
  if (from > to) { fail(res, 400, 'dateFrom no puede ser posterior a dateTo.'); return; }
  if (operation === 'overview') {
    const [data] = await rows(`SELECT (SELECT COUNT(*) FROM books WHERE deleted_at IS NULL) AS books,
      (SELECT COUNT(*) FROM book_copies WHERE deleted_at IS NULL) AS copies,
      (SELECT COUNT(*) FROM book_copies WHERE deleted_at IS NULL AND status='available') AS available,
      (SELECT COUNT(*) FROM book_copies WHERE deleted_at IS NULL AND status='on_loan') AS onLoan,
      (SELECT COUNT(*) FROM clients WHERE deleted_at IS NULL) AS clients,
      (SELECT COUNT(*) FROM loans WHERE status IN ('active','partially_returned')) AS activeLoans,
      (SELECT COUNT(*) FROM loan_details WHERE status='active' AND due_at<NOW()) AS overdueCopies`);
    ok(res, data); return;
  }
  if (operation === 'inventory') {
    const items = await rows(`SELECT b.id,b.title,b.isbn,COUNT(cp.id) AS copies,COALESCE(SUM(cp.status='available'),0) AS available,
      COALESCE(SUM(cp.status='on_loan'),0) AS onLoan,COALESCE(SUM(cp.status='damaged'),0) AS damaged,COALESCE(SUM(cp.status='lost'),0) AS lost
      FROM books b LEFT JOIN book_copies cp ON cp.book_id=b.id AND cp.deleted_at IS NULL WHERE b.deleted_at IS NULL GROUP BY b.id,b.title,b.isbn ORDER BY copies DESC,b.title LIMIT ${limit} OFFSET ${offset}`);
    ok(res, { items }); return;
  }
  if (operation === 'popular_books') {
    const items = await rows(`SELECT b.id,b.title,b.isbn,COUNT(*) AS loans FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id
      WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? GROUP BY b.id,b.title,b.isbn ORDER BY loans DESC,b.title LIMIT ${limit} OFFSET ${offset}`, [`${from} 00:00:00`, `${to} 23:59:59`]);
    ok(res, { items, period: { from, to } }); return;
  }
  if (operation === 'active_clients') {
    const items = await rows(`SELECT c.id,CONCAT(c.first_name,' ',c.last_name) AS client,COUNT(*) AS loans FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id
      WHERE l.status<>'cancelled' AND l.loan_date BETWEEN ? AND ? GROUP BY c.id,client ORDER BY loans DESC,client LIMIT ${limit} OFFSET ${offset}`, [`${from} 00:00:00`, `${to} 23:59:59`]);
    ok(res, { items, period: { from, to } }); return;
  }
  if (operation === 'loans' || operation === 'period') {
    const expression = groupBy === 'day' ? '%Y-%m-%d' : groupBy === 'year' ? '%Y' : '%Y-%m';
    const items = await rows(`SELECT DATE_FORMAT(loan_date,'${expression}') AS period,COUNT(*) AS loans FROM loans WHERE status<>'cancelled' AND loan_date BETWEEN ? AND ? GROUP BY period ORDER BY period`, [`${from} 00:00:00`, `${to} 23:59:59`]);
    ok(res, { items, period: { from, to, groupBy } }); return;
  }
  const items = await rows(`SELECT m.id,m.movement_type,m.previous_status,m.new_status,m.notes,m.moved_at,cp.copy_code,b.title
    FROM copy_movements m JOIN book_copies cp ON cp.id=m.copy_id JOIN books b ON b.id=cp.book_id WHERE m.moved_at BETWEEN ? AND ? ORDER BY m.moved_at DESC LIMIT ${limit} OFFSET ${offset}`,
    [`${from} 00:00:00`, `${to} 23:59:59`]);
  ok(res, { items, period: { from, to } });
}));
