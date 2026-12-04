import { env } from './env.js';

/** Configuración de la integración con n8n. Todo permanece en el servidor: nunca se envía al navegador. */
export const n8nConfig = {
  webhookUrl: env.N8N_WEBHOOK_URL,
  webhookToken: env.N8N_WEBHOOK_TOKEN,
  serviceSecret: env.N8N_SERVICE_SECRET,
  apiBaseUrl: `${(env.N8N_API_BASE_URL ?? env.APP_URL).replace(/\/+$/, '')}/api/v1`,
  timeoutMs: env.N8N_TIMEOUT_MS,
  actionTtlMinutes: env.AI_ACTION_TTL_MINUTES
} as const;

/** El asistente funciona solo si hay webhook y secreto compartido. */
export const isN8nConfigured = (): boolean => Boolean(n8nConfig.webhookUrl && n8nConfig.serviceSecret);
