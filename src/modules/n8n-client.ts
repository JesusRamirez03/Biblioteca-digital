
import { z } from 'zod';
import { n8nConfig } from '../config/n8n.js';

/** Error controlado de comunicación con el asistente. */
export class AgentError extends Error {
  constructor(
    message: string,
    readonly status: 502 | 503 | 504
  ) {
    super(message);
    this.name = 'AgentError';
  }
}

const cell = z.union([
  z.string().max(500),
  z.number(),
  z.boolean(),
  z.null()
]);

const structuredSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('table'),
    title: z.string().max(200).optional(),
    columns: z.array(
      z.object({
        key: z.string().max(60),
        label: z.string().max(80)
      })
    ).min(1).max(10),
    rows: z.array(z.record(z.string(), cell)).max(50)
  }),
  z.object({
    type: z.literal('list'),
    title: z.string().max(200).optional(),
    items: z.array(
      z.object({
        title: z.string().max(300),
        subtitle: z.string().max(500).optional()
      })
    ).max(50)
  })
]);

export type StructuredData = z.infer<typeof structuredSchema>;

export interface AgentReply {
  reply: string;
  data: StructuredData | null;
}

const MAX_REPLY = 8000;

/** Evita que un token firmado de delegación llegue al historial o al navegador. */
function redactSecrets(value: string): string {
  return value
    .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/g, '[TOKEN OCULTO]')
    .replace(/(delegationToken\s*[:=]\s*)[^\s,;]+/gi, '$1[TOKEN OCULTO]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, '$1[TOKEN OCULTO]');
}

const REPLY_KEYS = [
  'reply',
  'output',
  'text',
  'message',
  'response'
] as const;

/**
 * Extrae información útil de errores de conexión de Node.js.
 * No muestra tokens ni secretos.
 */
function getErrorDetails(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return {
      error: String(error)
    };
  }

  const cause = (error as Error & { cause?: unknown }).cause;

  let causeDetails: Record<string, unknown> | null = null;

  if (cause instanceof Error) {
    const nativeCause = cause as Error & {
      code?: string;
      errno?: number;
      syscall?: string;
      address?: string;
      port?: number;
    };

    causeDetails = {
      name: nativeCause.name,
      message: nativeCause.message,
      code: nativeCause.code,
      errno: nativeCause.errno,
      syscall: nativeCause.syscall,
      address: nativeCause.address,
      port: nativeCause.port
    };
  } else if (cause !== undefined) {
    causeDetails = {
      value: String(cause)
    };
  }

  return {
    name: error.name,
    message: error.message,
    cause: causeDetails
  };
}

/**
 * Normaliza las respuestas habituales de n8n:
 * objeto, arreglo de items, texto o salida del AI Agent.
 */
export function normalizeAgentResponse(raw: unknown): AgentReply {
  let value: unknown = raw;

  if (Array.isArray(value)) {
    value = value[0];
  }

  if (
    value &&
    typeof value === 'object' &&
    'json' in value &&
    typeof (value as { json: unknown }).json === 'object'
  ) {
    value = (value as { json: unknown }).json;
  }

  let reply = '';
  let data: unknown = null;

  if (typeof value === 'string') {
    reply = value;
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;

    for (const key of REPLY_KEYS) {
      if (
        typeof record[key] === 'string' &&
        (record[key] as string).trim()
      ) {
        reply = record[key] as string;
        break;
      }
    }

    data = record.data ?? record.structured ?? null;
  }

  reply = reply.trim();

  if (!reply) {
    throw new AgentError(
      'El asistente no devolvió una respuesta.',
      502
    );
  }

  const parsed = data
    ? structuredSchema.safeParse(data)
    : null;

  return {
    reply: redactSecrets(reply).slice(0, MAX_REPLY),
    data: parsed?.success ? parsed.data : null
  };
}

/**
 * Envía una solicitud al webhook principal de n8n.
 */
export async function callAgent(
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<AgentReply> {
  if (!n8nConfig.webhookUrl || !n8nConfig.serviceSecret) {
    throw new AgentError(
      'El asistente de IA todavía no está configurado.',
      503
    );
  }

  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    n8nConfig.timeoutMs
  );

  try {
    console.info('[ai] enviando solicitud a n8n:', {
      url: n8nConfig.webhookUrl,
      timeoutMs: n8nConfig.timeoutMs
    });

    const response = await fetchImpl(n8nConfig.webhookUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(n8nConfig.webhookToken
          ? {
            Authorization: `Bearer ${n8nConfig.webhookToken}`
          }
          : {})
      },
      body: JSON.stringify(payload)
    });

    const responseText = await response.text();

    console.info('[ai] respuesta recibida de n8n:', {
      status: response.status,
      ok: response.ok,
      contentType: response.headers.get('content-type')
    });

    if (!response.ok) {
      console.error('[ai] n8n respondió con error:', {
        status: response.status,
        body: responseText.slice(0, 500)
      });

      throw new AgentError(
        'El servicio del asistente respondió con un error.',
        502
      );
    }

    let parsed: unknown = responseText;

    try {
      parsed = JSON.parse(responseText);
    } catch {
      // Se permite que n8n devuelva texto plano.
    }

    return normalizeAgentResponse(parsed);

  } catch (error) {
    if (error instanceof AgentError) {
      throw error;
    }

    if (
      error instanceof Error &&
      (
        error.name === 'AbortError' ||
        controller.signal.aborted
      )
    ) {
      console.error('[ai] tiempo de espera agotado:', {
        timeoutMs: n8nConfig.timeoutMs,
        url: n8nConfig.webhookUrl
      });

      throw new AgentError(
        'El asistente tardó demasiado en responder. Intenta de nuevo.',
        504
      );
    }

    console.error(
      '[ai] no se pudo contactar con n8n:',
      getErrorDetails(error)
    );

    throw new AgentError(
      'No se pudo contactar con el servicio del asistente.',
      502
    );

  } finally {
    clearTimeout(timer);
  }
}
