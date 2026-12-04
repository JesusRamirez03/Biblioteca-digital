import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404);
  if (!req.originalUrl.startsWith('/api/') && req.accepts('html')) { res.render('errors/404', { pageTitle: 'Página no encontrada', path: req.originalUrl }); return; }
  res.json({ success: false, message: 'Recurso no encontrado' });
};

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({ success: false, message: 'Los datos enviados no son válidos.', errors: error.flatten() });
    return;
  }
  const err = error instanceof Error ? error : new Error('Error interno');
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY') {
    res.status(409).json({ success: false, message: 'Ya existe un registro con alguno de los datos únicos enviados.' });
    return;
  }
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
  const statusCode = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : 500;
  res.status(statusCode);
  const message = env.NODE_ENV === 'production' && statusCode >= 500 ? 'Ocurrió un error interno' : err.message;
  if (!req.originalUrl.startsWith('/api/') && req.accepts('html')) { res.render('errors/500', { pageTitle: 'Error', message, statusCode }); return; }
  res.json({ success: false, message, ...(env.NODE_ENV !== 'production' ? { stack: err.stack } : {}) });
};
