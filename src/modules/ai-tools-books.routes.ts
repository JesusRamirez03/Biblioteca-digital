import { Router, type RequestHandler } from 'express';
import { fetchPermissions } from './auth.middleware.js';
import { requireServiceAuth } from './ai-delegation.js';
import { asyncHandler, fail, like, ok, positiveId, rows, searchText } from './http.js';

/**
 * Herramientas de CONSULTA de libros para el agente (workflow 02 de n8n).
 * Rutas de solo lectura bajo /api/v1/ai-service/books|authors|categories.
 *
 * - Se autentican con el secreto de servicio + la delegación firmada (igual que /actions/propose).
 * - En cada llamada se vuelve a comprobar en MySQL que el administrador sigue activo y tiene
 *   `ai.use` y `books.view`: el agente nunca ve más de lo que vería ese administrador.
 * - Las respuestas son deliberadamente compactas (pocos campos, máx. 10 filas, textos recortados)
 *   para modelos locales con ventana de contexto pequeña.
 */
export const aiBooksToolsRouter = Router();

const STATUS_ES: Record<string, string> = { available: 'disponible', on_loan: 'prestado', damaged: 'dañado', lost: 'perdido', maintenance: 'en mantenimiento' };
const MAX_ROWS = 10;
const cut = (value: unknown, max: number): string | null => (value === null || value === undefined ? null : String(value).slice(0, max));

/** Exige que el administrador delegado tenga todos los permisos indicados (consulta fresca a MySQL). */
const requireTool = (...needed: string[]): RequestHandler => (req, res, next) => {
  void (async () => {
    const delegation = res.locals.aiDelegation!;
    const granted = await fetchPermissions(delegation.administratorId);
    if (!granted) { fail(res, 403, 'La cuenta del administrador no está activa.'); return; }
    const missing = ['ai.use', ...needed].filter((permission) => !granted.includes(permission));
    if (missing.length) { fail(res, 403, 'El administrador no tiene permiso para consultar esta información.'); return; }
    next();
  })().catch(next);
};

aiBooksToolsRouter.use('/books', requireServiceAuth, requireTool('books.view'));
aiBooksToolsRouter.use('/authors', requireServiceAuth, requireTool('books.view'));
aiBooksToolsRouter.use('/categories', requireServiceAuth, requireTool('books.view'));

/** GET /books/search?query=&author=&category=&isbn=&availability=available|unavailable&limit= */
aiBooksToolsRouter.get('/books/search', asyncHandler(async (req, res) => {
  const query = searchText(req.query.query);
  const author = searchText(req.query.author);
  const category = searchText(req.query.category);
  const isbn = String(req.query.isbn ?? '').replace(/[^0-9Xx]/g, '').slice(0, 20);
  const availability = String(req.query.availability ?? '');
  const limit = Math.min(MAX_ROWS, Math.max(1, Math.trunc(Number(req.query.limit)) || MAX_ROWS));

  const where: string[] = ['b.deleted_at IS NULL', `b.status='active'`];
  const params: unknown[] = [];
  if (query) { where.push('(b.title LIKE ? OR b.publisher LIKE ? OR b.description LIKE ?)'); params.push(like(query), like(query), like(query)); }
  if (author) { where.push(`EXISTS (SELECT 1 FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id AND CONCAT(a.first_name,' ',a.last_name) LIKE ?)`); params.push(like(author)); }
  if (category) { where.push('c.name LIKE ?'); params.push(like(category)); }
  if (isbn) { where.push(`REPLACE(b.isbn,'-','')=?`); params.push(isbn); }
  if (availability === 'available') where.push(`EXISTS (SELECT 1 FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL)`);
  if (availability === 'unavailable') where.push(`NOT EXISTS (SELECT 1 FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL)`);

  const from = `FROM books b LEFT JOIN categories c ON c.id=b.category_id WHERE ${where.join(' AND ')}`;
  const [count] = await rows(`SELECT COUNT(*) AS total ${from}`, params as never[]);
  const data = await rows(`SELECT b.id,b.title,b.isbn,b.publication_year,c.name AS category,
      (SELECT GROUP_CONCAT(CONCAT(a.first_name,' ',a.last_name) ORDER BY ba.author_order SEPARATOR ', ') FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id) AS authors,
      (SELECT COUNT(*) FROM book_copies cp WHERE cp.book_id=b.id AND cp.deleted_at IS NULL) AS copies,
      (SELECT COUNT(*) FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL) AS available
    ${from} ORDER BY b.title LIMIT ${limit}`, params as never[]);
  const total = Number(count?.total ?? 0);
  ok(res, {
    total, shown: data.length,
    note: total > data.length ? `Se muestran ${data.length} de ${total}. Pide al administrador que afine la búsqueda para ver los demás.` : undefined,
    books: data.map((b) => ({ id: b.id, title: cut(b.title, 150), authors: cut(b.authors, 150), category: b.category, isbn: b.isbn, year: b.publication_year, copies: Number(b.copies), available: Number(b.available) }))
  });
}));

/** GET /books/:id  Detalle con ejemplares y su estado. */
aiBooksToolsRouter.get('/books/:id', asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) { fail(res, 400, 'El identificador del libro debe ser un número.'); return; }
  const [book] = await rows(`SELECT b.id,b.title,b.isbn,b.description,b.publisher,b.publication_year,b.language,c.name AS category,
      (SELECT GROUP_CONCAT(CONCAT(a.first_name,' ',a.last_name) ORDER BY ba.author_order SEPARATOR ', ') FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id) AS authors
    FROM books b LEFT JOIN categories c ON c.id=b.category_id WHERE b.id=? AND b.deleted_at IS NULL AND b.status='active'`, [id]);
  if (!book) { fail(res, 404, 'No existe un libro activo con ese identificador.'); return; }
  const copies = await rows(`SELECT id,copy_code,status FROM book_copies WHERE book_id=? AND deleted_at IS NULL ORDER BY id LIMIT 15`, [id]);
  const [counts] = await rows(`SELECT COUNT(*) AS total,COALESCE(SUM(status='available'),0) AS available,COALESCE(SUM(status='on_loan'),0) AS on_loan FROM book_copies WHERE book_id=? AND deleted_at IS NULL`, [id]);
  ok(res, {
    id: book.id, title: book.title, authors: book.authors, category: book.category, isbn: book.isbn, publisher: book.publisher, year: book.publication_year, language: book.language,
    description: cut(book.description, 400),
    copies_total: Number(counts?.total ?? 0), copies_available: Number(counts?.available ?? 0), copies_on_loan: Number(counts?.on_loan ?? 0),
    copies: copies.map((c) => ({ id: c.id, code: c.copy_code, status: STATUS_ES[String(c.status)] ?? c.status }))
  });
}));

/** GET /authors?search= */
aiBooksToolsRouter.get('/authors', asyncHandler(async (req, res) => {
  const search = searchText(req.query.search);
  const data = await rows(`SELECT a.id,CONCAT(a.first_name,' ',a.last_name) AS name,
      (SELECT COUNT(*) FROM book_authors ba JOIN books b ON b.id=ba.book_id WHERE ba.author_id=a.id AND b.deleted_at IS NULL) AS books
    FROM authors a ${search ? `WHERE CONCAT(a.first_name,' ',a.last_name) LIKE ?` : ''} ORDER BY a.last_name,a.first_name LIMIT ${MAX_ROWS}`, search ? [like(search)] : []);
  ok(res, { shown: data.length, authors: data.map((a) => ({ id: a.id, name: a.name, books: Number(a.books) })) });
}));

/** GET /categories */
aiBooksToolsRouter.get('/categories', asyncHandler(async (_req, res) => {
  const data = await rows(`SELECT c.id,c.name,(SELECT COUNT(*) FROM books b WHERE b.category_id=c.id AND b.deleted_at IS NULL AND b.status='active') AS books
    FROM categories c WHERE c.is_active=1 AND c.deleted_at IS NULL ORDER BY c.name LIMIT 50`);
  ok(res, { categories: data.map((c) => ({ id: c.id, name: c.name, books: Number(c.books) })) });
}));
