import { Router } from 'express';
import { asyncHandler, fail, ok, pageParams, positiveId, rows } from './http.js';

export const catalogRouter = Router();
// Catálogo público: solo libros activos y no eliminados.
catalogRouter.get('/books', asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const search = String(req.query.search ?? '').trim();
  const params: unknown[] = [];
  let where = `b.status = 'active' AND b.deleted_at IS NULL`;
  if (search) { where += ` AND (b.title LIKE ? OR b.isbn LIKE ? OR EXISTS (SELECT 1 FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id AND CONCAT(a.first_name,' ',a.last_name) LIKE ?))`; params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  const data = await rows(`SELECT b.id, b.title, b.isbn, b.description, b.publisher, b.publication_year, b.language, b.cover_url, c.name AS category,
    (SELECT GROUP_CONCAT(CONCAT(a.first_name, ' ', a.last_name) ORDER BY ba.author_order SEPARATOR ', ') FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id) AS authors,
    (SELECT COUNT(*) FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL) AS available_copies
    FROM books b LEFT JOIN categories c ON c.id=b.category_id WHERE ${where} ORDER BY b.title LIMIT ? OFFSET ?`, [...params, limit, offset]);
  ok(res, { items: data, pagination: { limit, offset, count: data.length } });
}));
catalogRouter.get('/books/:id', asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const [book] = await rows(`SELECT b.id,b.title,b.isbn,b.description,b.publisher,b.publication_year,b.language,b.cover_url,c.name AS category,
    (SELECT GROUP_CONCAT(CONCAT(a.first_name,' ',a.last_name) SEPARATOR ', ') FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id) AS authors,
    (SELECT COUNT(*) FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL) AS available_copies
    FROM books b LEFT JOIN categories c ON c.id=b.category_id WHERE b.id=? AND b.status='active' AND b.deleted_at IS NULL`, [id]);
  if (!book) { fail(res, 404, 'Libro no encontrado.'); return; } ok(res, book);
}));
catalogRouter.get('/categories', asyncHandler(async (_req, res) => ok(res, await rows(`SELECT id,name,slug,description FROM categories WHERE is_active=1 AND deleted_at IS NULL ORDER BY name`))));
catalogRouter.get('/authors', asyncHandler(async (req, res) => {
  const search = String(req.query.search ?? '').trim();
  ok(res, await rows(`SELECT id,first_name,last_name,biography FROM authors ${search ? 'WHERE CONCAT(first_name, " ", last_name) LIKE ?' : ''} ORDER BY last_name,first_name LIMIT 100`, search ? [`%${search}%`] : []));
}));

// Las rutas administrativas del catálogo (libros, autores y categorías) están en catalog-admin.routes.ts.
