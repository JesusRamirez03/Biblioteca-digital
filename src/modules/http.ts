import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import { mysqlPool } from '../config/database.js';

export type Row = RowDataPacket & Record<string, any>;
export async function rows<T extends Row = Row>(sql: string, params: any[] = []): Promise<T[]> {
  const [result] = await mysqlPool.execute<T[]>(sql, params);
  return result;
}
export async function run(sql: string, params: any[] = []): Promise<ResultSetHeader> {
  const [result] = await mysqlPool.execute<ResultSetHeader>(sql, params);
  return result;
}
export function ok(res: Response, data: unknown, status = 200): void {
  res.status(status).json({ success: true, data });
}
export function fail(res: Response, status: number, message: string, details?: unknown): void {
  res.status(status).json({ success: false, message, ...(details ? { details } : {}) });
}
export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => { void fn(req, res, next).catch(next); };
}
export function positiveId(value: unknown): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
export function pageParams(query: Request['query']): { limit: number; offset: number } {
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const page = Math.max(1, Number(query.page) || 1);
  return { limit, offset: (page - 1) * limit };
}
export async function audit(req: Request, action: string, entityType: string, entityId: number | string | null, beforeData: unknown = null, afterData: unknown = null, source: 'api' | 'ai' = 'api'): Promise<void> {
  await run(
    `INSERT INTO audit_logs (administrator_id, action, entity_type, entity_id, before_data, after_data, ip_address, user_agent, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [req.session.administrator?.id ?? null, action, entityType, entityId === null ? null : String(entityId), beforeData === null ? null : JSON.stringify(beforeData), afterData === null ? null : JSON.stringify(afterData), req.ip ?? null, req.get('user-agent')?.slice(0, 500) ?? null, source]
  );
}

// ---------------------------------------------------------------------------
// Etapa 6: utilidades de listados paginados para las interfaces EJS
// ---------------------------------------------------------------------------
export interface ListParams { page: number; limit: number; offset: number }

/** Lee page/limit de la query. LIMIT/OFFSET se validan como enteros y se interpolan de forma segura. */
export function listParams(query: Request['query'], defaultLimit = 10): ListParams {
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(query.limit)) || defaultLimit));
  const page = Math.max(1, Math.trunc(Number(query.page)) || 1);
  return { page, limit, offset: (page - 1) * limit };
}

/** Respuesta estándar de listados: items + datos de paginación con total. */
export function okPage(res: Response, items: unknown[], total: number, params: ListParams): void {
  ok(res, { items, pagination: { page: params.page, limit: params.limit, offset: params.offset, count: items.length, total, pages: Math.max(1, Math.ceil(total / params.limit)) } });
}

/** Escapa los comodines de LIKE para que la búsqueda sea literal. */
export function like(value: string): string {
  return `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Texto de búsqueda recortado (máx. 100 caracteres). */
export function searchText(value: unknown): string {
  return String(value ?? '').trim().slice(0, 100);
}

/** Fecha YYYY-MM-DD válida o null. */
export function dateParam(value: unknown): string | null {
  const text = String(value ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) ? text : null;
}

/** Constructor sencillo de cláusulas WHERE con parámetros. */
export class Where {
  private readonly parts: string[] = [];
  readonly params: unknown[] = [];
  add(sql: string, ...values: unknown[]): this { this.parts.push(sql); this.params.push(...values); return this; }
  get sql(): string { return this.parts.length ? this.parts.join(' AND ') : '1=1'; }
}
