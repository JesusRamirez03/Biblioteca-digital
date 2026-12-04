import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_URL: z.string().url().default('http://localhost:3000'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET debe tener al menos 32 caracteres'),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3307),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().min(1),
  SESSION_DB_HOST: z.string().min(1).optional(),
  SESSION_DB_PORT: z.coerce.number().int().positive().optional(),
  SESSION_DB_USER: z.string().min(1).optional(),
  SESSION_DB_PASSWORD: z.string().optional(),
  SESSION_DB_NAME: z.string().min(1).optional(),
  // Integración con n8n (opcional hasta la Etapa 8; sin ella el asistente informa que no está configurado)
  N8N_WEBHOOK_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
  N8N_WEBHOOK_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(16).optional()),
  N8N_SERVICE_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(32, 'N8N_SERVICE_SECRET debe tener al menos 32 caracteres').optional()),
  N8N_API_BASE_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
  N8N_TIMEOUT_MS: z.coerce.number().min(1000).max(600000),
  AI_ACTION_TTL_MINUTES: z.coerce.number().int().min(1).max(120).default(10)
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('La configuración del entorno no es válida:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  SESSION_DB_HOST: parsed.data.SESSION_DB_HOST ?? parsed.data.DB_HOST,
  SESSION_DB_PORT: parsed.data.SESSION_DB_PORT ?? parsed.data.DB_PORT,
  SESSION_DB_USER: parsed.data.SESSION_DB_USER ?? parsed.data.DB_USER,
  SESSION_DB_PASSWORD: parsed.data.SESSION_DB_PASSWORD ?? parsed.data.DB_PASSWORD,
  SESSION_DB_NAME: parsed.data.SESSION_DB_NAME ?? parsed.data.DB_NAME
};
