import session from 'express-session';
import { createRequire } from 'node:module';
import { env } from './env.js';

const require = createRequire(import.meta.url);
const MySQLStoreFactory = require('express-mysql-session') as (
  sessionModule: typeof session
) => new (
  options: Record<string, unknown>
) => session.Store;

const MySQLStore = MySQLStoreFactory(session);

const sessionStore = new MySQLStore({
  host: env.SESSION_DB_HOST,
  port: env.SESSION_DB_PORT,
  user: env.SESSION_DB_USER,
  password: env.SESSION_DB_PASSWORD,
  database: env.SESSION_DB_NAME,
  createDatabaseTable: true,
  schema: {
    tableName: 'sessions',
    columnNames: {
      session_id: 'session_id',
      expires: 'expires',
      data: 'data'
    }
  }
});

export const sessionMiddleware = session({
  name: 'biblioteca.sid',
  secret: env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 4
  }
});
