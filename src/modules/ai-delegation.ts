import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { n8nConfig } from '../config/n8n.js';
import { fail } from './http.js';

/**
 * Autenticación entre servicios Express <-> n8n.
 *
 * - n8n llama a Express con `X-Service-Token` (secreto compartido) y con un token de delegación
 *   firmado que Express emitió para UNA conversación de UN administrador y que caduca pronto.
 * - Así, aunque el agente quiera, solo puede actuar en nombre del administrador que está
 *   conversando y con los permisos que ese administrador tiene en ese momento.
 */
const b64 = (input: Buffer | string): string => Buffer.from(input).toString('base64url');

export function safeEqual(a: string, b: string): boolean {
  const left = crypto.createHash('sha256').update(a).digest();
  const right = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

function signature(secret: string, body: string): string {
  return b64(crypto.createHmac('sha256', secret).update(`delegation.${body}`).digest());
}

export interface Delegation { administratorId: number; conversationId: number; expiresAt: number }

export function issueDelegation(administratorId: number, conversationId: number, ttlSeconds: number, secret = n8nConfig.serviceSecret): string {
  if (!secret) throw new Error('N8N_SERVICE_SECRET no está configurado.');
  const body = b64(JSON.stringify({ a: administratorId, c: conversationId, e: Math.floor(Date.now() / 1000) + ttlSeconds }));
  return `${body}.${signature(secret, body)}`;
}

export function verifyDelegation(token: string, secret = n8nConfig.serviceSecret): Delegation | null {
  if (!secret || typeof token !== 'string' || token.length > 600) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined || !safeEqual(sig, signature(secret, body))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { a?: unknown; c?: unknown; e?: unknown };
    if (!Number.isInteger(data.a) || !Number.isInteger(data.c) || !Number.isInteger(data.e)) return null;
    if ((data.e as number) < Math.floor(Date.now() / 1000)) return null;
    return { administratorId: data.a as number, conversationId: data.c as number, expiresAt: data.e as number };
  } catch { return null; }
}

declare module 'express-serve-static-core' {
  interface Locals { aiDelegation?: Delegation }
}

/** Middleware de las rutas que consume n8n: valida secreto compartido y delegación. */
export const requireServiceAuth: RequestHandler = (req, res, next) => {
  const secret = n8nConfig.serviceSecret;
  if (!secret) { fail(res, 503, 'La integración con n8n no está configurada.'); return; }
  const service = req.get('x-service-token') ?? '';
  if (!service || !safeEqual(service, secret)) { fail(res, 401, 'Credenciales de servicio no válidas.'); return; }
  const delegation = verifyDelegation(req.get('x-delegation-token') ?? '');
  if (!delegation) { fail(res, 401, 'La delegación expiró o no es válida.'); return; }
  res.locals.aiDelegation = delegation;
  next();
};
