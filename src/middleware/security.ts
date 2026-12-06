
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import type { RequestHandler } from 'express';
import { csrfSync } from 'csrf-sync';
import { env } from '../config/env.js';

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
      styleSrc: ["'self'", 'https://cdn.jsdelivr.net'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: env.NODE_ENV === 'production' ? [] : null
    }
  }
});

export const generalRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1500,
  skip: (req) => req.path.startsWith('/assets'),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Demasiadas solicitudes. Intenta más tarde.'
  }
});

export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Demasiados intentos. Intenta más tarde.'
  }
});

const csrf = csrfSync({
  getTokenFromRequest: (req) => {
    return req.headers['x-csrf-token'] as string | undefined;
  }
});

export const csrfProtection = csrf.csrfSynchronisedProtection;

export const csrfTokenLocals: RequestHandler = (req, res, next) => {
  res.locals.csrfToken = csrf.generateToken(req);
  next();
};
