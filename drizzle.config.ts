
import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
};

export default defineConfig({
  schema: './src/database/schema/index.ts',
  out: './drizzle',
  dialect: 'mysql',
  dbCredentials: {
    host: required('DB_HOST'),
    port: Number(process.env.DB_PORT ?? 3307),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),

    // TLS para evitar la recuperación de claves RSA sin cifrado.
    ssl: {
      rejectUnauthorized: false
    }
  },
  strict: true,
  verbose: true
});
