import { app } from './app.js';
import { env } from './config/env.js';
import { checkDatabaseConnection, mysqlPool } from './config/database.js';

async function startServer(): Promise<void> {
  try {
    await checkDatabaseConnection();
    console.log('Conexión con MySQL establecida.');

    const server = app.listen(env.PORT, () => {
      console.log(`Biblioteca Digital disponible en ${env.APP_URL}`);
      console.log(`Entorno: ${env.NODE_ENV}`);
      console.log(`Comprobación: ${env.APP_URL}/health`);
      console.log(`API: ${env.APP_URL}/api/v1/health`);
    });

    const shutdown = (signal: string): void => {
      console.log(`\n${signal}: cerrando servidor...`);
      server.close(() => {
        void mysqlPool.end().finally(() => process.exit(0));
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('No fue posible iniciar la aplicación:', error);
    await mysqlPool.end();
    process.exit(1);
  }
}

void startServer();
