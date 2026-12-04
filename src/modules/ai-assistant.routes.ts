import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { n8nConfig, isN8nConfigured } from '../config/n8n.js';
import { requireAuth, requirePermission, fetchPermissions } from './auth.middleware.js';
import { getActionDefinition, payloadHash } from './ai-actions.js';
import { issueDelegation } from './ai-delegation.js';
import { AgentError, callAgent } from './n8n-client.js';
import { asyncHandler, audit, fail, ok, positiveId, rows, run } from './http.js';

/**
 * Asistente IA (lado navegador). Express es el único intermediario entre el chat y n8n:
 * valida la sesión y los permisos, guarda el historial, llama al webhook y gestiona las
 * confirmaciones de operaciones que modifican datos.
 */
export const aiAssistantRouter = Router();
aiAssistantRouter.use(requireAuth);

type Row = Record<string, any>;
const asObject = (value: unknown): Row | null => {
  if (!value) return null;
  if (typeof value === 'string') { try { return JSON.parse(value) as Row; } catch { return null; } }
  return typeof value === 'object' ? value as Row : null;
};
const iso = (value: unknown): string | null => { const d = value instanceof Date ? value : value ? new Date(String(value)) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null; };

// Una sola solicitud en curso por conversación y un límite de mensajes por administrador.
const busyConversations = new Set<number>();
const messageLimiter = rateLimit({
  windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => `ai-${req.session.administrator?.id ?? 'anon'}`,
  validate: { keyGeneratorIpFallback: false },
  message: { success: false, message: 'Estás enviando mensajes muy rápido. Espera un momento.' }
});

async function ownConversation(administratorId: number, id: number): Promise<Row | undefined> {
  const [conversation] = await rows(`SELECT id,title,status,last_message_at,created_at FROM ai_conversations WHERE id=? AND administrator_id=? AND status='active'`, [id, administratorId]);
  return conversation;
}

/** Marca como vencidas las operaciones pendientes cuyo plazo terminó. */
async function expireActions(administratorId: number): Promise<void> {
  await run(`UPDATE ai_pending_actions SET status='expired',resolved_at=NOW() WHERE administrator_id=? AND status='pending' AND expires_at<NOW()`, [administratorId]);
}

function publicAction(row: Row): Row {
  const preview = asObject(row.preview) ?? {};
  return { id: row.id, type: row.action_type, summary: row.summary, lines: preview.lines ?? [], status: row.status, expiresAt: iso(row.expires_at), error: row.error_message ?? null, result: asObject(row.result_data)?.message ?? null };
}

async function loadActions(administratorId: number, ids: number[]): Promise<Map<number, Row>> {
  const map = new Map<number, Row>();
  if (!ids.length) return map;
  const data = await rows(`SELECT id,action_type,summary,preview,status,expires_at,error_message,result_data FROM ai_pending_actions WHERE administrator_id=? AND id IN (${ids.map(() => '?').join(',')})`, [administratorId, ...ids]);
  data.forEach((row) => map.set(Number(row.id), publicAction(row)));
  return map;
}

function serializeMessage(row: Row, actions: Map<number, Row>): Row {
  const metadata = asObject(row.metadata) ?? {};
  const ids: number[] = Array.isArray(metadata.actionIds) ? metadata.actionIds.map(Number) : [];
  return { id: row.id, role: row.role, content: row.content, data: metadata.data ?? null, actions: ids.map((id) => actions.get(id)).filter(Boolean), createdAt: iso(row.created_at) };
}

async function messagesByIds(administratorId: number, ids: number[]): Promise<Row[]> {
  const data = await rows(`SELECT id,role,content,metadata,created_at FROM ai_messages WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids);
  const actionIds = data.flatMap((m) => (asObject(m.metadata)?.actionIds ?? []) as number[]);
  const actions = await loadActions(administratorId, actionIds);
  return data.map((m) => serializeMessage(m, actions));
}

// ----- Estado y conversaciones ---------------------------------------------
aiAssistantRouter.get('/status', requirePermission('ai.use'), (_req, res) => { ok(res, { configured: isN8nConfigured() }); });

aiAssistantRouter.get('/conversations', requirePermission('ai.use'), asyncHandler(async (req, res) => {
  const data = await rows(`SELECT id,title,last_message_at,created_at FROM ai_conversations WHERE administrator_id=? AND status='active' ORDER BY COALESCE(last_message_at,created_at) DESC,id DESC LIMIT 50`, [req.session.administrator!.id]);
  ok(res, { items: data.map((c) => ({ id: c.id, title: c.title, lastMessageAt: iso(c.last_message_at ?? c.created_at) })) });
}));

aiAssistantRouter.post('/conversations', requirePermission('ai.use'), asyncHandler(async (req, res) => {
  const admin = req.session.administrator!;
  const [recent] = await rows(`SELECT COUNT(*) AS total FROM ai_conversations WHERE administrator_id=? AND created_at>DATE_SUB(NOW(),INTERVAL 1 HOUR)`, [admin.id]);
  if (Number(recent?.total ?? 0) >= 30) { fail(res, 429, 'Has creado demasiadas conversaciones. Intenta más tarde.'); return; }
  const result = await run('INSERT INTO ai_conversations(administrator_id) VALUES(?)', [admin.id]);
  ok(res, { id: result.insertId, title: null }, 201);
}));

aiAssistantRouter.get('/conversations/:id', requirePermission('ai.use'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); const admin = req.session.administrator!;
  if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const conversation = await ownConversation(admin.id, id);
  if (!conversation) { fail(res, 404, 'Conversación no encontrada.'); return; }
  await expireActions(admin.id);
  const data = (await rows('SELECT id,role,content,metadata,created_at FROM ai_messages WHERE conversation_id=? ORDER BY id DESC LIMIT 200', [id])).reverse();
  const actions = await loadActions(admin.id, data.flatMap((m) => (asObject(m.metadata)?.actionIds ?? []) as number[]));
  ok(res, { id: conversation.id, title: conversation.title, messages: data.map((m) => serializeMessage(m, actions)) });
}));

aiAssistantRouter.delete('/conversations/:id', requirePermission('ai.use'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); const admin = req.session.administrator!;
  if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const result = await run(`UPDATE ai_conversations SET status='archived' WHERE id=? AND administrator_id=? AND status='active'`, [id, admin.id]);
  if (!result.affectedRows) { fail(res, 404, 'Conversación no encontrada.'); return; }
  await run(`UPDATE ai_pending_actions SET status='cancelled',resolved_at=NOW() WHERE conversation_id=? AND status='pending'`, [id]);
  await audit(req, 'ai.conversation.archive', 'ai_conversation', id, null, null, 'ai');
  ok(res, { id });
}));

// ----- Mensajes ------------------------------------------------------------
aiAssistantRouter.post('/conversations/:id/messages', messageLimiter, requirePermission('ai.use'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); const admin = req.session.administrator!;
  if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const { content } = z.object({ content: z.string().trim().min(1, 'Escribe un mensaje.').max(2000, 'El mensaje es demasiado largo (máx. 2000 caracteres).') }).parse(req.body);
  const conversation = await ownConversation(admin.id, id);
  if (!conversation) { fail(res, 404, 'Conversación no encontrada.'); return; }
  if (!isN8nConfigured()) { fail(res, 503, 'El asistente de IA todavía no está configurado. Contacta al administrador del sistema.'); return; }
  if (busyConversations.has(id)) { fail(res, 409, 'Espera la respuesta anterior antes de enviar otro mensaje.'); return; }

  busyConversations.add(id);
  let userMessageId = 0;
  try {
    await expireActions(admin.id);
    const [last] = await rows('SELECT COALESCE(MAX(id),0) AS last_id FROM ai_pending_actions WHERE conversation_id=?', [id]);
    userMessageId = (await run('INSERT INTO ai_messages(conversation_id,role,content) VALUES(?,?,?)', [id, 'user', content])).insertId;
    let agent;
    try {
      agent = await callAgent({
        event: 'chat.message', conversationId: id, sessionId: `biblioteca-${admin.id}-${id}`, message: content, sentAt: new Date().toISOString(),
        administrator: { id: admin.id, name: `${admin.firstName} ${admin.lastName}`, permissions: admin.permissions },
        delegationToken: issueDelegation(admin.id, id, Math.ceil(n8nConfig.timeoutMs / 1000) + 60),
        apiBaseUrl: n8nConfig.apiBaseUrl
      });
    } catch (error) {
      await run('DELETE FROM ai_messages WHERE id=?', [userMessageId]); // el historial solo conserva intercambios completos
      if (error instanceof AgentError) { fail(res, error.status, error.message); return; }
      throw error;
    }
    // Las operaciones que el agente propuso durante esta respuesta aparecen como tarjetas de confirmación.
    const proposed = await rows(`SELECT id FROM ai_pending_actions WHERE conversation_id=? AND administrator_id=? AND status='pending' AND id>? ORDER BY id`, [id, admin.id, last?.last_id ?? 0]);
    const actionIds = proposed.map((a) => Number(a.id));
    const assistantId = (await run('INSERT INTO ai_messages(conversation_id,role,content,metadata) VALUES(?,?,?,?)', [id, 'assistant', agent.reply, JSON.stringify({ data: agent.data, actionIds })])).insertId;
    await run('UPDATE ai_conversations SET title=COALESCE(title,?),last_message_at=NOW() WHERE id=?', [content.slice(0, 80), id]);
    await audit(req, 'ai.message', 'ai_conversation', id, null, { length: content.length, proposedActions: actionIds }, 'ai');
    const [userMessage, assistantMessage] = await messagesByIds(admin.id, [userMessageId, assistantId]);
    ok(res, { userMessage, assistantMessage });
  } finally { busyConversations.delete(id); }
}));

// ----- Confirmación de operaciones -----------------------------------------
async function ownAction(req: Request): Promise<Row | null> {
  const id = positiveId(req.params.id);
  if (!id) return null;
  await expireActions(req.session.administrator!.id);
  const [action] = await rows('SELECT * FROM ai_pending_actions WHERE id=? AND administrator_id=?', [id, req.session.administrator!.id]);
  return action ?? null;
}

const STATUS_TEXT: Record<string, string> = { executed: 'Esta operación ya se ejecutó.', cancelled: 'Esta operación fue cancelada.', expired: 'Esta operación venció. Pide al asistente que la prepare de nuevo.', failed: 'Esta operación ya falló. Pide al asistente que la prepare de nuevo.', confirmed: 'Esta operación ya se está ejecutando.' };

async function appendAssistantNote(conversationId: number, actionId: number, text: string, administratorId: number): Promise<Row | undefined> {
  const id = (await run('INSERT INTO ai_messages(conversation_id,role,content,metadata) VALUES(?,?,?,?)', [conversationId, 'assistant', text, JSON.stringify({ actionIds: [actionId] })])).insertId;
  await run('UPDATE ai_conversations SET last_message_at=NOW() WHERE id=?', [conversationId]);
  return (await messagesByIds(administratorId, [id]))[0];
}

aiAssistantRouter.post('/actions/:id/confirm', requirePermission('ai.use'), asyncHandler(async (req, res) => {
  const admin = req.session.administrator!;
  const action = await ownAction(req);
  if (!action) { fail(res, 404, 'Operación no encontrada.'); return; }
  if (action.status !== 'pending') { fail(res, 409, STATUS_TEXT[String(action.status)] ?? 'La operación ya no está pendiente.'); return; }

  // Se revalida TODO al confirmar: permisos vigentes, esquema exacto de los datos y su huella.
  const permissions = await fetchPermissions(admin.id);
  if (!permissions || !permissions.includes(String(action.required_permission))) { fail(res, 403, 'Ya no tienes permiso para realizar esta operación.'); return; }
  const definition = getActionDefinition(String(action.action_type));
  const payload = asObject(action.payload);
  const parsed = definition && payload ? definition.schema.safeParse(payload) : null;
  if (!definition || !parsed?.success || payloadHash(definition.type, parsed.data) !== action.payload_hash) {
    await run(`UPDATE ai_pending_actions SET status='failed',resolved_at=NOW(),error_message='Los datos de la operación no son válidos.' WHERE id=? AND status='pending'`, [action.id]);
    fail(res, 409, 'Los datos de la operación no coinciden con lo que se te mostró. No se ejecutó nada.'); return;
  }
  if (!definition.execute) { fail(res, 409, 'La ejecución de esta operación se habilitará en la siguiente etapa (herramientas del agente). No se modificó ningún dato.'); return; }

  // Reserva atómica: solo una confirmación puede ejecutar la operación.
  const claim = await run(`UPDATE ai_pending_actions SET status='confirmed' WHERE id=? AND status='pending' AND expires_at>=NOW()`, [action.id]);
  if (!claim.affectedRows) { fail(res, 409, 'La operación ya no está disponible para confirmar.'); return; }
  try {
    const result = await definition.execute(parsed.data, { administratorId: admin.id, permissions, conversationId: Number(action.conversation_id) });
    await run(`UPDATE ai_pending_actions SET status='executed',resolved_at=NOW(),result_data=? WHERE id=?`, [JSON.stringify({ message: result.message, data: result.data ?? null }), action.id]);
    await audit(req, `ai.action.${definition.type}`, 'ai_pending_action', Number(action.id), null, { payload: parsed.data, result: result.data ?? null }, 'ai');
    const message = await appendAssistantNote(Number(action.conversation_id), Number(action.id), result.message, admin.id);
    ok(res, { action: (await loadActions(admin.id, [Number(action.id)])).get(Number(action.id)), message });
  } catch (error) {
    const text = (error instanceof Error ? error.message : 'No se pudo ejecutar la operación.').slice(0, 480);
    await run(`UPDATE ai_pending_actions SET status='failed',resolved_at=NOW(),error_message=? WHERE id=?`, [text, action.id]);
    await audit(req, `ai.action.${definition.type}.failed`, 'ai_pending_action', Number(action.id), null, { error: text }, 'ai');
    fail(res, 409, text);
  }
}));

aiAssistantRouter.post('/actions/:id/cancel', requirePermission('ai.use'), asyncHandler(async (req, res) => {
  const admin = req.session.administrator!;
  const action = await ownAction(req);
  if (!action) { fail(res, 404, 'Operación no encontrada.'); return; }
  const result = await run(`UPDATE ai_pending_actions SET status='cancelled',resolved_at=NOW() WHERE id=? AND status='pending'`, [action.id]);
  if (!result.affectedRows) { fail(res, 409, STATUS_TEXT[String(action.status)] ?? 'La operación ya no está pendiente.'); return; }
  await audit(req, 'ai.action.cancel', 'ai_pending_action', Number(action.id), null, { type: action.action_type }, 'ai');
  const message = await appendAssistantNote(Number(action.conversation_id), Number(action.id), 'De acuerdo, cancelé la operación. No se modificó ningún dato.', admin.id);
  ok(res, { action: (await loadActions(admin.id, [Number(action.id)])).get(Number(action.id)), message });
}));
