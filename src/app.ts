import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionMiddleware } from './config/session.js';
import {
  csrfProtection,
  csrfTokenLocals,
  generalRateLimit,
  securityHeaders
} from './middleware/security.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { webRouter } from './routes/web.routes.js';
import { apiRouter } from './routes/api.routes.js';
import { aiServiceRouter } from './modules/ai-service.routes.js';
import { aiBooksToolsRouter } from './modules/ai-tools-books.routes.js';
import { env } from './config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();

app.disable('x-powered-by');
app.set('trust proxy', env.NODE_ENV === 'production' ? 1 : false);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(securityHeaders);
app.use(generalRateLimit);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
// Rutas que consume n8n: se autentican por secreto de servicio + delegación, sin sesión ni CSRF.
app.use('/api/v1/ai-service', aiServiceRouter);
app.use('/api/v1/ai-service', aiBooksToolsRouter);
app.use(sessionMiddleware);
app.use(csrfTokenLocals);
app.use(csrfProtection);

app.use('/assets', express.static(path.join(__dirname, 'public'), {
  maxAge: env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true
}));

app.use('/', webRouter);
app.use('/api/v1', apiRouter);

app.use(notFoundHandler);
app.use(errorHandler);
