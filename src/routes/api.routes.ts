import { Router } from 'express';
import { checkDatabaseConnection } from '../config/database.js';
import { authRouter } from '../modules/auth.routes.js';
import { adminRouter } from '../modules/admin.routes.js';
import { catalogRouter } from '../modules/catalog.routes.js';
import { aiAssistantRouter } from '../modules/ai-assistant.routes.js';
import { catalogAdminRouter } from '../modules/catalog-admin.routes.js';
import { lookupsRouter } from '../modules/lookups.routes.js';
import { statisticsRouter } from '../modules/statistics.routes.js';
import { clientsRouter } from '../modules/clients.routes.js';
import { circulationRouter } from '../modules/circulation.routes.js';
import { systemRouter } from '../modules/system.routes.js';

export const apiRouter = Router();
apiRouter.get('/health', async (_req, res) => {
  try { await checkDatabaseConnection(); res.json({ success: true, data: { service: 'biblioteca-api', version: 'v1', status: 'ok', database: 'connected' } }); }
  catch { res.status(503).json({ success: false, message: 'Base de datos no disponible.' }); }
});
apiRouter.use('/auth', authRouter);
apiRouter.use('/catalog', catalogRouter);
apiRouter.use('/catalog', catalogAdminRouter);
apiRouter.use('/lookups', lookupsRouter);
apiRouter.use('/ai-assistant', aiAssistantRouter);
apiRouter.use('/statistics', statisticsRouter);
apiRouter.use('/clients', clientsRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/system', systemRouter);
apiRouter.use('/', circulationRouter);
