import crypto from 'node:crypto';
import { z } from 'zod';
import { rows } from './http.js';
import { mysqlPool } from '../config/database.js';

/**
 * Registro de operaciones que el asistente puede PROPONER y que solo se ejecutan tras la
 * confirmación explícita del administrador. Cada definición declara:
 *  - el permiso que el administrador necesita,
 *  - el esquema Zod exacto de los datos (se vuelve a validar al confirmar),
 *  - la vista previa que ve el administrador (se arma con datos reales de MySQL),
 *  - opcionalmente `execute`, que aplica las reglas de negocio reales (Etapa 9).
 */
export class ActionRejected extends Error { readonly status = 422; }

export interface Preview { summary: string; lines: Array<{ label: string; value: string }> }
export interface ActionContext { administratorId: number; permissions: string[]; conversationId: number }
export interface ActionResult { message: string; data?: unknown }

export interface ActionDefinition<T = unknown> {
  type: string; label: string; permission: string; schema: z.ZodType<T>;
  preview(payload: T): Promise<Preview>;
  execute?(payload: T, context: ActionContext): Promise<ActionResult>;
}

const positive = z.number().int().positive();
const fmtDate = (value: unknown): string => { const d = new Date(String(value)); return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(d); };
const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(',');

async function setting(key: string, fallback: number): Promise<number> {
  const [row] = await rows('SELECT setting_value FROM library_settings WHERE setting_key=?', [key]);
  const value = Number(row?.setting_value);
  return Number.isFinite(value) ? value : fallback;
}

const loanCreate: ActionDefinition<{ clientId: number; copyIds: number[]; dueAt?: string; notes?: string | null }> = {
  type: 'loan.create', label: 'Registrar préstamo', permission: 'loans.create',
  schema: z.object({
    clientId: positive,
    copyIds: z.array(positive).min(1).max(20).refine((ids) => new Set(ids).size === ids.length, 'No repitas ejemplares.'),
    dueAt: z.string().datetime().optional(), notes: z.string().max(5000).nullable().optional()
  }).strict(),
  async preview(payload) {
    const [client] = await rows(`SELECT id,CONCAT(first_name,' ',last_name) AS name,status,
      (SELECT COUNT(*) FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=c.id AND ld.status='active') AS active_loans FROM clients c WHERE id=? AND deleted_at IS NULL`, [payload.clientId]);
    if (!client) throw new ActionRejected('El cliente indicado no existe.');
    if (client.status !== 'active') throw new ActionRejected(`El cliente ${client.name} no está activo y no puede recibir préstamos.`);
    const copies = await rows(`SELECT cp.id,cp.copy_code,cp.status,b.title FROM book_copies cp JOIN books b ON b.id=cp.book_id WHERE cp.id IN (${placeholders(payload.copyIds.length)}) AND cp.deleted_at IS NULL`, payload.copyIds);
    if (copies.length !== payload.copyIds.length) throw new ActionRejected('Alguno de los ejemplares indicados no existe.');
    const unavailable = copies.filter((c) => c.status !== 'available');
    if (unavailable.length) throw new ActionRejected(`No están disponibles: ${unavailable.map((c) => `${c.title} (${c.copy_code})`).join(', ')}.`);
    const max = await setting('max_active_loans_per_client', 5);
    if (Number(client.active_loans) + copies.length > max) throw new ActionRejected(`El cliente superaría el límite de ${max} ejemplares activos (ya tiene ${client.active_loans}).`);
    const days = await setting('loan_duration_days', 14);
    const due = payload.dueAt ? new Date(payload.dueAt) : new Date(Date.now() + days * 86400000);
    if (due.getTime() <= Date.now()) throw new ActionRejected('La fecha de vencimiento debe ser posterior a hoy.');
    return { summary: `Registrar préstamo de ${copies.length} ejemplar(es) a ${client.name}`, lines: [
      { label: 'Cliente', value: String(client.name) },
      { label: 'Ejemplares', value: copies.map((c) => `${c.title} (${c.copy_code})`).join('; ') },
      { label: 'Vence', value: fmtDate(due) },
      ...(payload.notes ? [{ label: 'Notas', value: payload.notes }] : [])
    ] };
  }
};

const returnRegister: ActionDefinition<{ loanDetailId: number; copyCondition: 'good' | 'damaged' | 'lost'; observations?: string | null }> = {
  type: 'return.register', label: 'Registrar devolución', permission: 'returns.create',
  schema: z.object({ loanDetailId: positive, copyCondition: z.enum(['good', 'damaged', 'lost']).default('good'), observations: z.string().max(5000).nullable().optional() }).strict(),
  async preview(payload) {
    const [row] = await rows(`SELECT ld.id,ld.status,ld.due_at,l.loan_number,CONCAT(c.first_name,' ',c.last_name) AS client,cp.copy_code,b.title,
        GREATEST(0,CEIL(TIMESTAMPDIFF(SECOND,ld.due_at,NOW())/86400)) AS days_late
      FROM loan_details ld JOIN loans l ON l.id=ld.loan_id JOIN clients c ON c.id=l.client_id JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id WHERE ld.id=?`, [payload.loanDetailId]);
    if (!row) throw new ActionRejected('El ejemplar prestado indicado no existe.');
    if (row.status !== 'active') throw new ActionRejected('Ese ejemplar ya no está pendiente de devolución.');
    const condition = { good: 'Buen estado', damaged: 'Dañado', lost: 'Perdido' }[payload.copyCondition];
    return { summary: `Registrar la devolución de «${row.title}» (${row.copy_code}) de ${row.client}`, lines: [
      { label: 'Préstamo', value: String(row.loan_number) }, { label: 'Cliente', value: String(row.client) },
      { label: 'Ejemplar', value: `${row.title} (${row.copy_code})` }, { label: 'Vencía', value: fmtDate(row.due_at) },
      { label: 'Días de retraso', value: String(row.days_late) }, { label: 'Condición', value: condition },
      ...(payload.observations ? [{ label: 'Observaciones', value: payload.observations }] : [])
    ] };
  }
};

const clientSetStatus: ActionDefinition<{ clientId: number; status: 'active' | 'inactive' | 'blocked' }> = {
  type: 'client.set_status', label: 'Cambiar estado de un cliente', permission: 'clients.disable',
  schema: z.object({ clientId: positive, status: z.enum(['active', 'inactive', 'blocked']) }).strict(),
  async preview(payload) {
    const [client] = await rows(`SELECT id,CONCAT(first_name,' ',last_name) AS name,status FROM clients WHERE id=? AND deleted_at IS NULL`, [payload.clientId]);
    if (!client) throw new ActionRejected('El cliente indicado no existe.');
    if (client.status === payload.status) throw new ActionRejected(`El cliente ${client.name} ya tiene ese estado.`);
    const labels: Record<string, string> = { active: 'Activo', inactive: 'Inactivo', blocked: 'Bloqueado' };
    return { summary: `Cambiar el estado de ${client.name} a «${labels[payload.status]}»`, lines: [
      { label: 'Cliente', value: String(client.name) }, { label: 'Estado actual', value: labels[String(client.status)] ?? String(client.status) }, { label: 'Nuevo estado', value: labels[payload.status]! }] };
  }
};


/** Ejecuta la operación y su bitácora dentro de una transacción MySQL. */
async function auditAi(connection: import('mysql2/promise').PoolConnection, administratorId: number, action: string, entityType: string, entityId: number, data: unknown): Promise<void> {
  await connection.execute(
    `INSERT INTO audit_logs(administrator_id,action,entity_type,entity_id,after_data,source,created_at)
     VALUES(?,?,?,?,?,'ai',NOW())`,
    [administratorId, action, entityType, String(entityId), JSON.stringify(data)]
  );
}

loanCreate.execute = async (payload, context) => {
  const connection = await mysqlPool.getConnection();
  try {
    await connection.beginTransaction();
    const [clientRows] = await connection.execute<any[]>(
      `SELECT id,status,CONCAT(first_name,' ',last_name) AS name FROM clients WHERE id=? AND deleted_at IS NULL FOR UPDATE`,
      [payload.clientId]
    );
    const client = clientRows[0];
    if (!client || client.status !== 'active') throw new ActionRejected('El cliente ya no existe o no está activo.');
    const [countRows] = await connection.execute<any[]>(
      `SELECT COUNT(*) AS total FROM loan_details ld JOIN loans l ON l.id=ld.loan_id WHERE l.client_id=? AND ld.status='active'`,
      [payload.clientId]
    );
    const max = await setting('max_active_loans_per_client', 5);
    if (Number(countRows[0]?.total ?? 0) + payload.copyIds.length > max) throw new ActionRejected(`El cliente superaría el límite de ${max} ejemplares activos.`);
    const marks = placeholders(payload.copyIds.length);
    const [copyRows] = await connection.execute<any[]>(
      `SELECT cp.id,cp.copy_code,cp.status,b.title FROM book_copies cp JOIN books b ON b.id=cp.book_id WHERE cp.id IN (${marks}) AND cp.deleted_at IS NULL FOR UPDATE`,
      payload.copyIds
    );
    if (copyRows.length !== payload.copyIds.length || copyRows.some((copy: any) => copy.status !== 'available')) throw new ActionRejected('Uno o más ejemplares dejaron de estar disponibles. No se registró el préstamo.');
    const days = await setting('loan_duration_days', 14);
    const dueAt = payload.dueAt ? new Date(payload.dueAt) : new Date(Date.now() + days * 86400000);
    if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() <= Date.now()) throw new ActionRejected('La fecha de vencimiento debe ser futura.');
    const loanNumber = `PRE-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${crypto.randomUUID().slice(0,8).toUpperCase()}`;
    const [loanResult] = await connection.execute<import('mysql2').ResultSetHeader>(
      `INSERT INTO loans(loan_number,client_id,created_by,loan_date,status,notes) VALUES(?,?,?,NOW(),'active',?)`,
      [loanNumber, payload.clientId, context.administratorId, payload.notes ?? null]
    );
    for (const copy of copyRows) {
      const [detailResult] = await connection.execute<import('mysql2').ResultSetHeader>(
        `INSERT INTO loan_details(loan_id,copy_id,due_at,status) VALUES(?,?,?,'active')`,
        [loanResult.insertId, copy.id, dueAt]
      );
      await connection.execute('INSERT INTO active_copy_loans(copy_id,loan_detail_id) VALUES(?,?)', [copy.id, detailResult.insertId]);
      await connection.execute("UPDATE book_copies SET status='on_loan',updated_at=NOW() WHERE id=?", [copy.id]);
      await connection.execute(
        `INSERT INTO copy_movements(copy_id,loan_detail_id,administrator_id,movement_type,previous_status,new_status,moved_at) VALUES(?,?,?,'loaned','available','on_loan',NOW())`,
        [copy.id, detailResult.insertId, context.administratorId]
      );
    }
    await auditAi(connection, context.administratorId, 'ai.loan.create', 'loan', loanResult.insertId, { loanNumber, clientId: payload.clientId, copyIds: payload.copyIds, dueAt: dueAt.toISOString() });
    await connection.commit();
    return { message: `Préstamo ${loanNumber} registrado correctamente para ${client.name}.`, data: { loanId: loanResult.insertId, loanNumber, copyCount: copyRows.length, dueAt: dueAt.toISOString() } };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
};

returnRegister.execute = async (payload, context) => {
  const connection = await mysqlPool.getConnection();
  try {
    await connection.beginTransaction();
    const [detailRows] = await connection.execute<any[]>(
      `SELECT ld.id,ld.loan_id,ld.copy_id,ld.due_at,ld.status,cp.status AS copy_status,cp.copy_code,b.title,l.loan_number
       FROM loan_details ld JOIN book_copies cp ON cp.id=ld.copy_id JOIN books b ON b.id=cp.book_id JOIN loans l ON l.id=ld.loan_id
       WHERE ld.id=? FOR UPDATE`, [payload.loanDetailId]
    );
    const detail = detailRows[0];
    if (!detail || detail.status !== 'active' || detail.copy_status !== 'on_loan') throw new ActionRejected('El ejemplar ya no está pendiente de devolución. No se modificó ningún dato.');
    const returnedAt = new Date();
    const dueAt = new Date(detail.due_at);
    const grace = await setting('fine_grace_days', 0);
    const daily = await setting('fine_daily_rate', 5);
    const cap = await setting('fine_max_amount', 500);
    const [fineSetting] = await rows('SELECT setting_value FROM library_settings WHERE setting_key=?', ['fine_enabled']);
    const rawFineEnabled = fineSetting?.setting_value;
    const enabled = rawFineEnabled === undefined ? true : (rawFineEnabled === false || rawFineEnabled === 0 || rawFineEnabled === 'false' || rawFineEnabled === '0') ? false : true;
    const lateDays = Math.max(0, Math.ceil((returnedAt.getTime() - dueAt.getTime()) / 86400000) - grace);
    const fineAmount = enabled ? Math.min(cap, Math.round(lateDays * daily * 100) / 100) : 0;
    const [returnResult] = await connection.execute<import('mysql2').ResultSetHeader>(
      `INSERT INTO returns(loan_detail_id,received_by,returned_at,copy_condition,observations) VALUES(?,?,?,?,?)`,
      [payload.loanDetailId, context.administratorId, returnedAt, payload.copyCondition, payload.observations ?? null]
    );
    const copyStatus = payload.copyCondition === 'good' ? 'available' : payload.copyCondition === 'damaged' ? 'damaged' : 'lost';
    await connection.execute("UPDATE loan_details SET status='returned',returned_at=?,updated_at=NOW() WHERE id=?", [returnedAt, payload.loanDetailId]);
    await connection.execute('DELETE FROM active_copy_loans WHERE copy_id=?', [detail.copy_id]);
    await connection.execute('UPDATE book_copies SET status=?,updated_at=NOW() WHERE id=?', [copyStatus, detail.copy_id]);
    await connection.execute(
      `INSERT INTO copy_movements(copy_id,loan_detail_id,administrator_id,movement_type,previous_status,new_status,notes,moved_at) VALUES(?,?,?,'returned','on_loan',?,?,NOW())`,
      [detail.copy_id, payload.loanDetailId, context.administratorId, copyStatus, payload.observations ?? null]
    );
    if (fineAmount > 0) await connection.execute(
      `INSERT INTO fines(loan_detail_id,amount,daily_rate_snapshot,grace_days_snapshot,days_overdue,calculated_through,status) VALUES(?,?,?,?,?,?,'pending')`,
      [payload.loanDetailId, fineAmount, daily, grace, lateDays, returnedAt]
    );
    const [remainingRows] = await connection.execute<any[]>("SELECT COUNT(*) AS total FROM loan_details WHERE loan_id=? AND status='active'", [detail.loan_id]);
    await connection.execute('UPDATE loans SET status=?,updated_at=NOW() WHERE id=?', [Number(remainingRows[0]?.total ?? 0) === 0 ? 'returned' : 'partially_returned', detail.loan_id]);
    await auditAi(connection, context.administratorId, 'ai.return.register', 'return', returnResult.insertId, { loanDetailId: payload.loanDetailId, copyCondition: payload.copyCondition, fineAmount });
    await connection.commit();
    return { message: `Devolución de «${detail.title}» (${detail.copy_code}) registrada correctamente${fineAmount > 0 ? `. Multa generada: $${fineAmount.toFixed(2)} MXN` : '.'}`, data: { returnId: returnResult.insertId, fineAmount, currency: 'MXN', copyStatus } };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
};

clientSetStatus.execute = async (payload, context) => {
  const connection = await mysqlPool.getConnection();
  try {
    await connection.beginTransaction();
    const [clientRows] = await connection.execute<any[]>(
      `SELECT id,status,CONCAT(first_name,' ',last_name) AS name FROM clients WHERE id=? AND deleted_at IS NULL FOR UPDATE`, [payload.clientId]
    );
    const client = clientRows[0];
    if (!client) throw new ActionRejected('El cliente ya no existe.');
    if (client.status === payload.status) throw new ActionRejected('El cliente ya tiene ese estado.');
    await connection.execute('UPDATE clients SET status=?,updated_at=NOW() WHERE id=?', [payload.status, payload.clientId]);
    await auditAi(connection, context.administratorId, 'ai.client.set_status', 'client', payload.clientId, { previousStatus: client.status, status: payload.status });
    await connection.commit();
    const labels: Record<string, string> = { active: 'activo', inactive: 'inactivo', blocked: 'bloqueado' };
    return { message: `El estado de ${client.name} cambió a ${labels[payload.status]}.`, data: { clientId: payload.clientId, previousStatus: client.status, status: payload.status } };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
};

export const actionRegistry: Record<string, ActionDefinition<any>> = {
  [loanCreate.type]: loanCreate, [returnRegister.type]: returnRegister, [clientSetStatus.type]: clientSetStatus
};

export const getActionDefinition = (type: string): ActionDefinition<any> | undefined => (Object.hasOwn(actionRegistry, type) ? actionRegistry[type] : undefined);

/** JSON canónico (claves ordenadas) para que el hash no dependa del orden de propiedades. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).filter((k) => record[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Huella que liga la confirmación a la operación y datos concretos que se mostraron. */
export const payloadHash = (type: string, payload: unknown): string => crypto.createHash('sha256').update(canonicalJson({ type, payload })).digest('hex');
