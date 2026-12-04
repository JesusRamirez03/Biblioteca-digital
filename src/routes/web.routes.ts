import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { refreshPermissions } from '../modules/auth.middleware.js';
import { modules, navigation, type ModuleConfig } from '../ui/modules.js';

export const webRouter = Router();

/* ---------------------------------------------------------------------------
 * Utilidades
 * ------------------------------------------------------------------------- */
const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void): RequestHandler =>
  (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };

/** Exige sesión web y revalida cuenta y permisos en MySQL; opcionalmente exige un permiso. */
function guard(permission?: string): RequestHandler {
  return wrap(async (req, res, next) => {
    if (!req.session.administrator) { res.redirect('/login'); return; }
    if (!(await refreshPermissions(req))) { res.redirect('/login'); return; }
    if (permission && !req.session.administrator!.permissions.includes(permission)) {
      res.status(403).render('errors/403', { pageTitle: 'Acceso restringido', path: req.originalUrl }); return;
    }
    next();
  });
}

interface PageOptions {
  view: string; title: string; active: string; heading?: string;
  scripts?: string[]; styles?: string[]; charts?: boolean; data?: Record<string, unknown>;
}

/** Renderiza una página administrativa dentro del layout común. */
function renderAdmin(req: Request, res: Response, options: PageOptions): void {
  const administrator = req.session.administrator!;
  res.render('admin/layout', {
    pageTitle: `${options.title} | Biblioteca Digital`,
    activePage: options.active,
    heading: options.heading ?? options.title,
    administrator, permissions: administrator.permissions, navigation,
    view: options.view, pageScripts: options.scripts ?? [], pageStyles: options.styles ?? [], usesCharts: options.charts ?? false,
    pageData: { permissions: administrator.permissions, administrator: { id: administrator.id, firstName: administrator.firstName, lastName: administrator.lastName, email: administrator.email }, ...(options.data ?? {}) }
  });
}

function notFound(req: Request, res: Response): void {
  res.status(404).render('errors/404', { pageTitle: 'Página no encontrada', path: req.originalUrl });
}

const isId = (value: unknown): boolean => typeof value === 'string' && /^[1-9]\d{0,17}$/.test(value);

function pageModule(key: string | undefined): ModuleConfig | undefined {
  if (!key || key === 'pending-returns' || !Object.hasOwn(modules, key)) return undefined;
  return modules[key];
}

/* ---------------------------------------------------------------------------
 * Páginas públicas
 * ------------------------------------------------------------------------- */
webRouter.get('/', (_req, res) => { res.render('home', { pageTitle: 'Biblioteca Digital' }); });

webRouter.get('/login', (req, res) => {
  if (req.session.administrator) { res.redirect('/admin'); return; }
  res.render('admin/login', { pageTitle: 'Iniciar sesión | Biblioteca Digital' });
});

webRouter.get('/health', (_req, res) => { res.json({ success: true, service: 'biblioteca-digital', status: 'ok' }); });

/* ---------------------------------------------------------------------------
 * Panel administrativo: páginas con vista propia
 * ------------------------------------------------------------------------- */
webRouter.get('/admin', guard(), (req, res) => {
  const permissions = req.session.administrator!.permissions;
  if (!permissions.includes('dashboard.view')) {
    const first = navigation.flatMap((group) => group.items).find((item) => item.key !== 'dashboard' && permissions.includes(item.permission));
    if (first) { res.redirect(first.href); return; }
    res.status(403).render('errors/403', { pageTitle: 'Acceso restringido', path: req.originalUrl }); return;
  }
  renderAdmin(req, res, { view: 'dashboard', title: 'Panel general', heading: 'Resumen general', active: 'dashboard', scripts: ['dashboard.js'], charts: true });
});

webRouter.get('/admin/profile', guard(), (req, res) => {
  renderAdmin(req, res, { view: 'profile/index', title: 'Mi perfil', active: 'profile', scripts: ['profile.js'] });
});

webRouter.get('/admin/ai-assistant', guard('ai.use'), (req, res) => {
  renderAdmin(req, res, { view: 'ai-assistant/index', title: 'Asistente IA', active: 'ai-assistant', scripts: ['chat.js'], styles: ['chat.css'] });
});

webRouter.get('/admin/statistics', guard('statistics.view'), (req, res) => {
  renderAdmin(req, res, { view: 'statistics/index', title: 'Estadísticas y reportes', heading: 'Estadísticas', active: 'statistics', scripts: ['statistics.js'], charts: true });
});

webRouter.get('/admin/roles', guard('roles.manage'), (req, res) => {
  renderAdmin(req, res, { view: 'roles/index', title: 'Roles y permisos', active: 'roles', scripts: ['roles.js'] });
});

webRouter.get('/admin/settings', guard('settings.manage'), (req, res) => {
  renderAdmin(req, res, { view: 'settings/index', title: 'Configuración', active: 'settings', scripts: ['settings.js'] });
});

webRouter.get('/admin/loans/new', guard('loans.create'), (req, res) => {
  renderAdmin(req, res, { view: 'loans/new', title: 'Nuevo préstamo', heading: 'Nuevo préstamo', active: 'loans', scripts: ['loans-new.js'] });
});

webRouter.get('/admin/returns/new', guard('returns.create'), (req, res) => {
  const config = modules['pending-returns']!;
  renderAdmin(req, res, { view: 'crud/index', title: config.title, active: 'returns', scripts: ['crud.js'], data: { page: 'list', module: config } });
});

/* ---------------------------------------------------------------------------
 * Panel administrativo: módulos CRUD (listado, alta, detalle, edición)
 * ------------------------------------------------------------------------- */
webRouter.get('/admin/:module', wrap((req, res) => {
  const config = pageModule(String(req.params.module));
  if (!config) { notFound(req, res); return; }
  guard(config.permissions.view)(req, res, () => {
    renderAdmin(req, res, { view: 'crud/index', title: config.title, active: config.nav, scripts: ['crud.js'], data: { page: 'list', module: config } });
  });
}));

webRouter.get('/admin/:module/new', wrap((req, res) => {
  const config = pageModule(String(req.params.module));
  if (!config || !config.form || !config.permissions.create) { notFound(req, res); return; }
  guard(config.permissions.create)(req, res, () => {
    renderAdmin(req, res, { view: 'crud/form', title: `Nuevo ${config.singular}`, active: config.nav, scripts: ['crud.js'], data: { page: 'form', mode: 'create', module: config } });
  });
}));

webRouter.get('/admin/:module/:id', wrap((req, res) => {
  const config = pageModule(String(req.params.module));
  if (!config || !config.detail || !isId(req.params.id)) { notFound(req, res); return; }
  guard(config.permissions.view)(req, res, () => {
    renderAdmin(req, res, { view: 'crud/detail', title: `Detalle de ${config.singular}`, active: config.nav, scripts: ['crud.js'], data: { page: 'detail', module: config, recordId: String(req.params.id) } });
  });
}));

webRouter.get('/admin/:module/:id/edit', wrap((req, res) => {
  const config = pageModule(String(req.params.module));
  if (!config || !config.form || !config.permissions.update || !isId(req.params.id)) { notFound(req, res); return; }
  guard(config.permissions.update)(req, res, () => {
    renderAdmin(req, res, { view: 'crud/form', title: `Editar ${config.singular}`, active: config.nav, scripts: ['crud.js'], data: { page: 'form', mode: 'edit', module: config, recordId: String(req.params.id) } });
  });
}));
