import { Router } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { z } from 'zod';
import { mysqlPool } from '../config/database.js';
import { requireAuth, requirePermission } from './auth.middleware.js';
import { asyncHandler, audit, fail, like, listParams, ok, okPage, positiveId, rows, run, searchText, Where } from './http.js';

/**
 * Rutas administrativas del catálogo: libros, autores y categorías.
 * Montadas bajo /api/v1/catalog/admin/... (las rutas públicas están en catalog.routes.ts).
 */
export const catalogAdminRouter = Router();
catalogAdminRouter.use(requireAuth);

const emptyToNull = (v: unknown): unknown => (typeof v === 'string' && v.trim() === '' ? null : v);
const optionalText = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

function slugify(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 140);
}

// ============================ LIBROS ======================================
const bookSchema = z.object({
  title: z.string().trim().min(1).max(255),
  isbn: optionalText(20),
  categoryId: z.number().int().positive().nullable().optional(),
  description: optionalText(10000),
  publisher: optionalText(180),
  publicationYear: z.number().int().min(0).max(9999).nullable().optional(),
  language: optionalText(60),
  coverUrl: z.preprocess(emptyToNull, z.string().trim().url().max(1000).nullable().optional()),
  status: z.enum(['active', 'inactive']).optional(),
  authorIds: z.array(z.number().int().positive()).max(20).default([])
});

async function assertBookReferences(connection: PoolConnection | null, categoryId: number | null | undefined, authorIds: number[]): Promise<string | null> {
  const query = async (sql: string, params: unknown[]): Promise<unknown[]> => connection ? ((await connection.execute(sql, params as never))[0] as unknown[]) : rows(sql, params as never[]);
  if (categoryId) {
    const found = await query('SELECT id FROM categories WHERE id=? AND is_active=1 AND deleted_at IS NULL', [categoryId]);
    if (!found.length) return 'La categoría seleccionada no existe o está inactiva.';
  }
  const unique = [...new Set(authorIds)];
  if (unique.length) {
    const found = await query(`SELECT id FROM authors WHERE id IN (${unique.map(() => '?').join(',')})`, unique);
    if (found.length !== unique.length) return 'Alguno de los autores seleccionados no existe.';
  }
  return null;
}

catalogAdminRouter.get('/admin/books', requirePermission('books.view'), asyncHandler(async (req, res) => {
  const params = listParams(req.query);
  const search = searchText(req.query.search);
  const categoryId = positiveId(req.query.categoryId);
  const authorId = positiveId(req.query.authorId);
  const status = String(req.query.status ?? '');
  const availability = String(req.query.availability ?? '');
  const where = new Where().add('b.deleted_at IS NULL');
  if (search) where.add(`(b.title LIKE ? OR b.isbn LIKE ? OR b.publisher LIKE ? OR EXISTS (SELECT 1 FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id AND CONCAT(a.first_name,' ',a.last_name) LIKE ?))`, like(search), like(search), like(search), like(search));
  if (categoryId) where.add('b.category_id=?', categoryId);
  if (authorId) where.add('EXISTS (SELECT 1 FROM book_authors ba WHERE ba.book_id=b.id AND ba.author_id=?)', authorId);
  if (['active', 'inactive'].includes(status)) where.add('b.status=?', status);
  if (availability === 'available') where.add(`EXISTS (SELECT 1 FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL)`);
  if (availability === 'unavailable') where.add(`NOT EXISTS (SELECT 1 FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL)`);
  const [total] = await rows(`SELECT COUNT(*) AS total FROM books b WHERE ${where.sql}`, where.params as never[]);
  const data = await rows(`SELECT b.id,b.title,b.isbn,b.category_id,c.name AS category,b.publisher,b.publication_year,b.language,b.cover_url,b.status,b.created_at,
      (SELECT GROUP_CONCAT(CONCAT(a.first_name,' ',a.last_name) ORDER BY ba.author_order SEPARATOR ', ') FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=b.id) AS authors,
      (SELECT COUNT(*) FROM book_copies cp WHERE cp.book_id=b.id AND cp.deleted_at IS NULL) AS copies,
      (SELECT COUNT(*) FROM book_copies cp WHERE cp.book_id=b.id AND cp.status='available' AND cp.deleted_at IS NULL) AS available_copies
    FROM books b LEFT JOIN categories c ON c.id=b.category_id WHERE ${where.sql}
    ORDER BY b.id DESC LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
  okPage(res, data, Number(total?.total ?? 0), params);
}));

catalogAdminRouter.get('/admin/books/:id', requirePermission('books.view'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const [book] = await rows(`SELECT b.id,b.title,b.isbn,b.description,b.publisher,b.publication_year,b.language,b.cover_url,b.status,b.category_id,c.name AS category,b.created_at,b.updated_at
    FROM books b LEFT JOIN categories c ON c.id=b.category_id WHERE b.id=? AND b.deleted_at IS NULL`, [id]);
  if (!book) { fail(res, 404, 'Libro no encontrado.'); return; }
  const authors = await rows(`SELECT a.id,CONCAT(a.first_name,' ',a.last_name) AS name FROM book_authors ba JOIN authors a ON a.id=ba.author_id WHERE ba.book_id=? ORDER BY ba.author_order`, [id]);
  const [counts] = await rows(`SELECT COUNT(*) AS copies,COALESCE(SUM(status='available'),0) AS available_copies,COALESCE(SUM(status='on_loan'),0) AS on_loan_copies FROM book_copies WHERE book_id=? AND deleted_at IS NULL`, [id]);
  ok(res, { ...book, author_ids: authors.map((a) => Number(a.id)), authors: authors.map((a) => a.name).join(', '), authors_detail: authors, copies: Number(counts?.copies ?? 0), available_copies: Number(counts?.available_copies ?? 0), on_loan_copies: Number(counts?.on_loan_copies ?? 0) });
}));

catalogAdminRouter.get('/admin/books/:id/copies', requirePermission('books.view'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const data = await rows(`SELECT id,copy_code,status,acquisition_date,condition_notes FROM book_copies WHERE book_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 200`, [id]);
  ok(res, { items: data });
}));

catalogAdminRouter.post('/admin/books', requirePermission('books.create'), asyncHandler(async (req, res) => {
  const b = bookSchema.parse(req.body);
  const problem = await assertBookReferences(null, b.categoryId, b.authorIds);
  if (problem) { fail(res, 400, problem); return; }
  const connection = await mysqlPool.getConnection();
  let id = 0;
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute('INSERT INTO books (category_id,isbn,title,description,publisher,publication_year,language,cover_url,status) VALUES (?,?,?,?,?,?,?,?,?)',
      [b.categoryId ?? null, b.isbn ?? null, b.title, b.description ?? null, b.publisher ?? null, b.publicationYear ?? null, b.language ?? null, b.coverUrl ?? null, b.status ?? 'active']);
    id = (result as { insertId: number }).insertId;
    for (const [i, authorId] of [...new Set(b.authorIds)].entries()) await connection.execute('INSERT INTO book_authors (book_id,author_id,author_order) VALUES (?,?,?)', [id, authorId, i + 1]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  await audit(req, 'books.create', 'book', id, null, b);
  ok(res, { id }, 201);
}));

catalogAdminRouter.patch('/admin/books/:id', requirePermission('books.update'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const b = bookSchema.partial().parse(req.body);
  const [before] = await rows('SELECT * FROM books WHERE id=? AND deleted_at IS NULL', [id]);
  if (!before) { fail(res, 404, 'Libro no encontrado.'); return; }
  const problem = await assertBookReferences(null, b.categoryId, b.authorIds ?? []);
  if (problem) { fail(res, 400, problem); return; }
  const columns: Record<string, string> = { title: 'title', isbn: 'isbn', categoryId: 'category_id', description: 'description', publisher: 'publisher', publicationYear: 'publication_year', language: 'language', coverUrl: 'cover_url', status: 'status' };
  const entries = Object.entries(b).filter(([key, value]) => columns[key] && value !== undefined);
  if (!entries.length && b.authorIds === undefined) { fail(res, 400, 'No hay campos para actualizar.'); return; }
  const connection = await mysqlPool.getConnection();
  try {
    await connection.beginTransaction();
    if (entries.length) await connection.execute(`UPDATE books SET ${entries.map(([k]) => `${columns[k]}=?`).join(',')},updated_at=NOW() WHERE id=?`, [...entries.map(([, v]) => v ?? null), id]);
    if (b.authorIds !== undefined) {
      await connection.execute('DELETE FROM book_authors WHERE book_id=?', [id]);
      for (const [i, authorId] of [...new Set(b.authorIds)].entries()) await connection.execute('INSERT INTO book_authors (book_id,author_id,author_order) VALUES (?,?,?)', [id, authorId, i + 1]);
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  await audit(req, 'books.update', 'book', id, before, b);
  ok(res, { id });
}));

catalogAdminRouter.delete('/admin/books/:id', requirePermission('books.delete'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const [onLoan] = await rows(`SELECT COUNT(*) AS total FROM book_copies WHERE book_id=? AND status='on_loan' AND deleted_at IS NULL`, [id]);
  if (Number(onLoan?.total ?? 0) > 0) { fail(res, 409, 'No se puede eliminar: el libro tiene ejemplares prestados.'); return; }
  const result = await run(`UPDATE books SET deleted_at=NOW(),status='inactive' WHERE id=? AND deleted_at IS NULL`, [id]);
  if (!result.affectedRows) { fail(res, 404, 'Libro no encontrado.'); return; }
  await audit(req, 'books.delete', 'book', id);
  ok(res, { id });
}));

// ============================ CATEGORÍAS ==================================
const categorySchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.preprocess(emptyToNull, z.string().trim().min(1).max(140).regex(/^[a-z0-9-]+$/, 'Usa minúsculas, números y guiones.').nullable().optional()),
  description: optionalText(5000)
});

catalogAdminRouter.get('/admin/categories', requirePermission('categories.manage'), asyncHandler(async (req, res) => {
  const params = listParams(req.query);
  const search = searchText(req.query.search);
  const status = String(req.query.status ?? '');
  const where = new Where().add('c.deleted_at IS NULL');
  if (search) where.add('(c.name LIKE ? OR c.slug LIKE ?)', like(search), like(search));
  if (status === 'active') where.add('c.is_active=1');
  if (status === 'inactive') where.add('c.is_active=0');
  const [total] = await rows(`SELECT COUNT(*) AS total FROM categories c WHERE ${where.sql}`, where.params as never[]);
  const data = await rows(`SELECT c.id,c.name,c.slug,c.description,c.is_active,c.created_at,(SELECT COUNT(*) FROM books b WHERE b.category_id=c.id AND b.deleted_at IS NULL) AS book_count
    FROM categories c WHERE ${where.sql} ORDER BY c.name LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
  okPage(res, data, Number(total?.total ?? 0), params);
}));

catalogAdminRouter.get('/admin/categories/:id', requirePermission('categories.manage'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const [category] = await rows('SELECT id,name,slug,description,is_active,created_at,updated_at FROM categories WHERE id=? AND deleted_at IS NULL', [id]);
  if (!category) { fail(res, 404, 'Categoría no encontrada.'); return; }
  ok(res, category);
}));

catalogAdminRouter.get('/admin/categories/:id/books', requirePermission('categories.manage'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  ok(res, { items: await rows(`SELECT id,title,isbn,status FROM books WHERE category_id=? AND deleted_at IS NULL ORDER BY title LIMIT 200`, [id]) });
}));

catalogAdminRouter.post('/admin/categories', requirePermission('categories.manage'), asyncHandler(async (req, res) => {
  const b = categorySchema.parse(req.body);
  const slug = b.slug || slugify(b.name);
  if (!slug) { fail(res, 400, 'No fue posible generar el identificador (slug) de la categoría.'); return; }
  const r = await run('INSERT INTO categories(name,slug,description) VALUES(?,?,?)', [b.name, slug, b.description ?? null]);
  await audit(req, 'categories.create', 'category', r.insertId, null, { ...b, slug });
  ok(res, { id: r.insertId }, 201);
}));

catalogAdminRouter.patch('/admin/categories/:id', requirePermission('categories.manage'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const b = categorySchema.partial().parse(req.body);
  const [before] = await rows('SELECT name,slug,description FROM categories WHERE id=? AND deleted_at IS NULL', [id]);
  if (!before) { fail(res, 404, 'Categoría no encontrada.'); return; }
  const columns: Record<string, string> = { name: 'name', slug: 'slug', description: 'description' };
  const entries = Object.entries(b).filter(([k, v]) => columns[k] && v !== undefined && !(k === 'slug' && v === null));
  if (!entries.length) { fail(res, 400, 'No hay campos para actualizar.'); return; }
  await run(`UPDATE categories SET ${entries.map(([k]) => `${columns[k]}=?`).join(',')},updated_at=NOW() WHERE id=?`, [...entries.map(([, v]) => v ?? null), id]);
  await audit(req, 'categories.update', 'category', id, before, b);
  ok(res, { id });
}));

catalogAdminRouter.patch('/admin/categories/:id/status', requirePermission('categories.manage'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const isActive = z.boolean().parse(req.body.isActive);
  const r = await run('UPDATE categories SET is_active=?,updated_at=NOW() WHERE id=? AND deleted_at IS NULL', [isActive ? 1 : 0, id]);
  if (!r.affectedRows) { fail(res, 404, 'Categoría no encontrada.'); return; }
  await audit(req, 'categories.status', 'category', id, null, { isActive });
  ok(res, { id, isActive });
}));

// ============================ AUTORES =====================================
const authorSchema = z.object({
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  biography: optionalText(10000)
});

catalogAdminRouter.get('/admin/authors', requirePermission('authors.manage'), asyncHandler(async (req, res) => {
  const params = listParams(req.query);
  const search = searchText(req.query.search);
  const where = new Where();
  if (search) where.add(`CONCAT(a.first_name,' ',a.last_name) LIKE ?`, like(search));
  const [total] = await rows(`SELECT COUNT(*) AS total FROM authors a WHERE ${where.sql}`, where.params as never[]);
  const data = await rows(`SELECT a.id,a.first_name,a.last_name,a.biography,a.created_at,
      (SELECT COUNT(*) FROM book_authors ba JOIN books b ON b.id=ba.book_id WHERE ba.author_id=a.id AND b.deleted_at IS NULL) AS book_count
    FROM authors a WHERE ${where.sql} ORDER BY a.last_name,a.first_name LIMIT ${params.limit} OFFSET ${params.offset}`, where.params as never[]);
  okPage(res, data, Number(total?.total ?? 0), params);
}));

catalogAdminRouter.get('/admin/authors/:id', requirePermission('authors.manage'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const [author] = await rows('SELECT id,first_name,last_name,biography,created_at,updated_at FROM authors WHERE id=?', [id]);
  if (!author) { fail(res, 404, 'Autor no encontrado.'); return; }
  ok(res, author);
}));

catalogAdminRouter.get('/admin/authors/:id/books', requirePermission('authors.manage'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  ok(res, { items: await rows(`SELECT b.id,b.title,b.isbn,b.status FROM books b JOIN book_authors ba ON ba.book_id=b.id WHERE ba.author_id=? AND b.deleted_at IS NULL ORDER BY b.title LIMIT 200`, [id]) });
}));

catalogAdminRouter.post('/admin/authors', requirePermission('authors.manage'), asyncHandler(async (req, res) => {
  const b = authorSchema.parse(req.body);
  const r = await run('INSERT INTO authors(first_name,last_name,biography) VALUES(?,?,?)', [b.firstName, b.lastName, b.biography ?? null]);
  await audit(req, 'authors.create', 'author', r.insertId, null, b);
  ok(res, { id: r.insertId }, 201);
}));

catalogAdminRouter.patch('/admin/authors/:id', requirePermission('authors.manage'), asyncHandler(async (req, res) => {
  const id = positiveId(req.params.id); if (!id) { fail(res, 400, 'Identificador inválido.'); return; }
  const b = authorSchema.partial().parse(req.body);
  const [before] = await rows('SELECT first_name,last_name,biography FROM authors WHERE id=?', [id]);
  if (!before) { fail(res, 404, 'Autor no encontrado.'); return; }
  const columns: Record<string, string> = { firstName: 'first_name', lastName: 'last_name', biography: 'biography' };
  const entries = Object.entries(b).filter(([k, v]) => columns[k] && v !== undefined);
  if (!entries.length) { fail(res, 400, 'No hay campos para actualizar.'); return; }
  await run(`UPDATE authors SET ${entries.map(([k]) => `${columns[k]}=?`).join(',')},updated_at=NOW() WHERE id=?`, [...entries.map(([, v]) => v ?? null), id]);
  await audit(req, 'authors.update', 'author', id, before, b);
  ok(res, { id });
}));
