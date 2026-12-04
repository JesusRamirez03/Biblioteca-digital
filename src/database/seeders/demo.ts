
import 'dotenv/config';
import bcrypt from 'bcrypt';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { mysqlPool } from '../../config/database.js';

type IdRow = RowDataPacket & { id: number };
type SqlValue = string | number | boolean | Date | null;

const now = new Date();
const dateOffset = (days: number): Date => new Date(now.getTime() + days * 86_400_000);
const dateSql = (date: Date): string => date.toISOString().slice(0, 19).replace('T', ' ');

async function oneId(
  connection: PoolConnection,
  sql: string,
  values: SqlValue[] = []
): Promise<number | null> {
  const [rows] = await connection.execute<IdRow[]>(sql, values);
  return rows[0]?.id ?? null;
}

function requireDetailId(detailIds: Record<string, number>, loanNumber: string): number {
  const id = detailIds[loanNumber];

  if (id === undefined) {
    throw new Error(
      `No se encontró el detalle del préstamo ${loanNumber} durante el seed de demostración.`
    );
  }

  return id;
}

async function ensureAdmin(
  connection: PoolConnection,
  firstName: string,
  lastName: string,
  email: string,
  roleId: number,
  passwordHash: string
): Promise<number> {
  let id = await oneId(
    connection,
    'SELECT id FROM administrators WHERE email = ?',
    [email]
  );

  if (id === null) {
    const [result] = await connection.execute<ResultSetHeader>(
      'INSERT INTO administrators (first_name,last_name,email,password_hash,phone,status) VALUES (?,?,?,?,?,?)',
      [firstName, lastName, email, passwordHash, '8710000000', 'active']
    );

    id = result.insertId;
  }

  await connection.execute(
    'INSERT INTO administrator_roles (administrator_id,role_id) VALUES (?,?) ON DUPLICATE KEY UPDATE role_id=VALUES(role_id)',
    [id, roleId]
  );

  return id;
}

async function ensureClient(
  connection: PoolConnection,
  item: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: string;
    status: string;
  }
): Promise<number> {
  const existing = await oneId(
    connection,
    'SELECT id FROM clients WHERE email = ?',
    [item.email]
  );

  if (existing !== null) return existing;

  const [result] = await connection.execute<ResultSetHeader>(
    'INSERT INTO clients (first_name,last_name,email,phone,address,status,notes) VALUES (?,?,?,?,?,?,?)',
    [
      item.firstName,
      item.lastName,
      item.email,
      item.phone,
      item.address,
      item.status,
      'Registro de demostración para pruebas locales.'
    ]
  );

  return result.insertId;
}

async function ensureCategory(
  connection: PoolConnection,
  name: string,
  slug: string,
  description: string
): Promise<number> {
  const existing = await oneId(
    connection,
    'SELECT id FROM categories WHERE slug = ?',
    [slug]
  );

  if (existing !== null) return existing;

  const [result] = await connection.execute<ResultSetHeader>(
    'INSERT INTO categories (name,slug,description,is_active) VALUES (?,?,?,1)',
    [name, slug, description]
  );

  return result.insertId;
}

async function ensureAuthor(
  connection: PoolConnection,
  firstName: string,
  lastName: string,
  biography: string
): Promise<number> {
  const existing = await oneId(
    connection,
    'SELECT id FROM authors WHERE first_name=? AND last_name=? LIMIT 1',
    [firstName, lastName]
  );

  if (existing !== null) return existing;

  const [result] = await connection.execute<ResultSetHeader>(
    'INSERT INTO authors (first_name,last_name,biography,birth_date) VALUES (?,?,?,?)',
    [firstName, lastName, biography, '1970-01-01 00:00:00']
  );

  return result.insertId;
}

async function ensureBook(
  connection: PoolConnection,
  item: {
    isbn: string;
    title: string;
    categoryId: number;
    publisher: string;
    year: number;
    description: string;
    authorId: number;
  }
): Promise<number> {
  let id = await oneId(
    connection,
    'SELECT id FROM books WHERE isbn=?',
    [item.isbn]
  );

  if (id === null) {
    const [result] = await connection.execute<ResultSetHeader>(
      'INSERT INTO books (category_id,isbn,title,description,publisher,publication_year,language,status) VALUES (?,?,?,?,?,?,?,?)',
      [
        item.categoryId,
        item.isbn,
        item.title,
        item.description,
        item.publisher,
        item.year,
        'Español',
        'active'
      ]
    );

    id = result.insertId;
  }

  await connection.execute(
    'INSERT IGNORE INTO book_authors (book_id,author_id,author_order) VALUES (?,?,1)',
    [id, item.authorId]
  );

  return id;
}

async function ensureCopy(
  connection: PoolConnection,
  bookId: number,
  code: string,
  status: string
): Promise<number> {
  const existing = await oneId(
    connection,
    'SELECT id FROM book_copies WHERE copy_code=?',
    [code]
  );

  if (existing !== null) return existing;

  const [result] = await connection.execute<ResultSetHeader>(
    'INSERT INTO book_copies (book_id,copy_code,acquisition_date,acquisition_price,status,condition_notes) VALUES (?,?,?,?,?,?)',
    [
      bookId,
      code,
      dateSql(dateOffset(-180)),
      (80 + (bookId % 20) * 7).toFixed(2),
      status,
      'Ejemplar de prueba generado por el seeder.'
    ]
  );

  return result.insertId;
}

async function ensureLoan(
  connection: PoolConnection,
  loanNumber: string,
  clientId: number,
  adminId: number,
  loanDate: Date,
  status: string,
  notes: string
): Promise<number> {
  const existing = await oneId(
    connection,
    'SELECT id FROM loans WHERE loan_number=?',
    [loanNumber]
  );

  if (existing !== null) return existing;

  const [result] = await connection.execute<ResultSetHeader>(
    'INSERT INTO loans (loan_number,client_id,created_by,loan_date,status,notes) VALUES (?,?,?,?,?,?)',
    [loanNumber, clientId, adminId, dateSql(loanDate), status, notes]
  );

  return result.insertId;
}

async function ensureLoanDetail(
  connection: PoolConnection,
  loanId: number,
  copyId: number,
  dueAt: Date,
  status: string,
  returnedAt: Date | null
): Promise<number> {
  const existing = await oneId(
    connection,
    'SELECT id FROM loan_details WHERE loan_id=? AND copy_id=? LIMIT 1',
    [loanId, copyId]
  );

  if (existing !== null) return existing;

  const [result] = await connection.execute<ResultSetHeader>(
    'INSERT INTO loan_details (loan_id,copy_id,due_at,status,returned_at) VALUES (?,?,?,?,?)',
    [
      loanId,
      copyId,
      dateSql(dueAt),
      status,
      returnedAt ? dateSql(returnedAt) : null
    ]
  );

  return result.insertId;
}

async function ensureMovement(
  connection: PoolConnection,
  copyId: number,
  detailId: number | null,
  adminId: number,
  type: string,
  previous: string | null,
  next: string | null,
  notes: string,
  movedAt: Date
): Promise<void> {
  const existing = await oneId(
    connection,
    'SELECT id FROM copy_movements WHERE copy_id=? AND movement_type=? AND notes=? LIMIT 1',
    [copyId, type, notes]
  );

  if (existing !== null) return;

  await connection.execute(
    'INSERT INTO copy_movements (copy_id,loan_detail_id,administrator_id,movement_type,previous_status,new_status,notes,moved_at) VALUES (?,?,?,?,?,?,?,?)',
    [
      copyId,
      detailId,
      adminId,
      type,
      previous,
      next,
      notes,
      dateSql(movedAt)
    ]
  );
}

async function main(): Promise<void> {
  const connection = await mysqlPool.getConnection();

  try {
    await connection.beginTransaction();

    const [roleRows] = await connection.execute<
      (RowDataPacket & { id: number; code: string })[]
    >(
      "SELECT id,code FROM roles WHERE code IN ('administrador','bibliotecario','supervisor')"
    );

    const roleMap = new Map(roleRows.map((role) => [role.code, role.id]));

    const administratorRoleId = roleMap.get('administrador');

    if (administratorRoleId === undefined) {
      throw new Error(
        'No existe el rol administrador. Ejecuta primero: npm run db:seed'
      );
    }

    const demoPasswordHash = await bcrypt.hash('BibliotecaDemo2026!', 12);

    const adminId = await ensureAdmin(
      connection,
      'Admin',
      'Demo',
      'admin.demo@biblioteca.local',
      administratorRoleId,
      demoPasswordHash
    );

    await ensureAdmin(
      connection,
      'Laura',
      'Bibliotecaria',
      'laura.biblioteca@biblioteca.local',
      roleMap.get('bibliotecario') ?? administratorRoleId,
      demoPasswordHash
    );

    await ensureAdmin(
      connection,
      'Carlos',
      'Supervisor',
      'carlos.supervisor@biblioteca.local',
      roleMap.get('supervisor') ?? administratorRoleId,
      demoPasswordHash
    );

    const clientData = [
      ['Ana', 'Martínez', 'ana.martinez@demo.local', '8711000001', 'Centro, Torreón', 'active'],
      ['Luis', 'Hernández', 'luis.hernandez@demo.local', '8711000002', 'Las Etnias, Torreón', 'active'],
      ['María', 'García', 'maria.garcia@demo.local', '8711000003', 'Campestre, Torreón', 'active'],
      ['José', 'López', 'jose.lopez@demo.local', '8711000004', 'Nueva California, Torreón', 'active'],
      ['Sofía', 'Rodríguez', 'sofia.rodriguez@demo.local', '8711000005', 'Residencial del Norte, Torreón', 'active'],
      ['Diego', 'Pérez', 'diego.perez@demo.local', '8711000006', 'Centro, Gómez Palacio', 'active'],
      ['Valeria', 'Sánchez', 'valeria.sanchez@demo.local', '8711000007', 'Filadelfia, Gómez Palacio', 'active'],
      ['Daniel', 'Ramírez', 'daniel.ramirez@demo.local', '8711000008', 'Los Ángeles, Torreón', 'active'],
      ['Camila', 'Cruz', 'camila.cruz@demo.local', '8711000009', 'Ampliación Los Ángeles, Torreón', 'active'],
      ['Miguel', 'Flores', 'miguel.flores@demo.local', '8711000010', 'Viñedos, Torreón', 'active'],
      ['Fernanda', 'Gómez', 'fernanda.gomez@demo.local', '8711000011', 'Centro, Lerdo', 'inactive'],
      ['Andrés', 'Díaz', 'andres.diaz@demo.local', '8711000012', 'Nogales, Torreón', 'active'],
      ['Paola', 'Reyes', 'paola.reyes@demo.local', '8711000013', 'El Fresno, Torreón', 'blocked'],
      ['Jorge', 'Morales', 'jorge.morales@demo.local', '8711000014', 'Centro, Torreón', 'active'],
      ['Regina', 'Ortiz', 'regina.ortiz@demo.local', '8711000015', 'San Isidro, Gómez Palacio', 'active']
    ] as const;

    const clientIds: number[] = [];

    for (const [firstName, lastName, email, phone, address, status] of clientData) {
      clientIds.push(
        await ensureClient(connection, {
          firstName,
          lastName,
          email,
          phone,
          address,
          status
        })
      );
    }

    const categoryData = [
      ['Novela', 'novela', 'Narrativa de ficción y novelas.'],
      ['Ciencia ficción', 'ciencia-ficcion', 'Historias especulativas y futuristas.'],
      ['Fantasía', 'fantasia', 'Mundos imaginarios y fantasía épica.'],
      ['Historia', 'historia', 'Historia universal y regional.'],
      ['Ciencia', 'ciencia', 'Divulgación y textos científicos.'],
      ['Tecnología', 'tecnologia', 'Computación, ingeniería y tecnología.'],
      ['Desarrollo personal', 'desarrollo-personal', 'Hábitos, aprendizaje y crecimiento personal.'],
      ['Infantil', 'infantil', 'Lecturas para niñas y niños.']
    ] as const;

    const categoryIds: number[] = [];

    for (const [name, slug, description] of categoryData) {
      categoryIds.push(
        await ensureCategory(connection, name, slug, description)
      );
    }

    const authorData = [
      ['Gabriel', 'García Márquez', 'Escritor colombiano, referente de la literatura latinoamericana.'],
      ['Isabel', 'Allende', 'Escritora chilena reconocida por sus novelas.'],
      ['Juan', 'Rulfo', 'Escritor mexicano, autor de narrativa fundamental.'],
      ['Julio', 'Cortázar', 'Escritor argentino de cuentos y novelas.'],
      ['Elena', 'Poniatowska', 'Escritora y periodista mexicana.'],
      ['Carlos', 'Fuentes', 'Novelista y ensayista mexicano.'],
      ['Isaac', 'Asimov', 'Autor de ciencia ficción y divulgación científica.'],
      ['J. R. R.', 'Tolkien', 'Autor británico de literatura fantástica.'],
      ['Yuval Noah', 'Harari', 'Historiador y ensayista.'],
      ['Carl', 'Sagan', 'Astrónomo y divulgador científico.'],
      ['Robert C.', 'Martin', 'Autor de libros sobre ingeniería de software.'],
      ['Antoine', 'de Saint-Exupéry', 'Escritor y aviador francés.']
    ] as const;

    const authorIds: number[] = [];

    for (const [first, last, bio] of authorData) {
      authorIds.push(await ensureAuthor(connection, first, last, bio));
    }

    const bookData = [
      ['9780307474728', 'Cien años de soledad', 0, 0, 'Editorial Sudamericana', 1967, 'Saga familiar ambientada en Macondo.'],
      ['9788401352836', 'La casa de los espíritus', 0, 1, 'Plaza & Janés', 1982, 'Novela familiar de Isabel Allende.'],
      ['9786070728791', 'Pedro Páramo', 0, 2, 'Fondo de Cultura Económica', 1955, 'Novela ambientada en Comala.'],
      ['9788437604947', 'Rayuela', 0, 3, 'Cátedra', 1963, 'Novela experimental de Julio Cortázar.'],
      ['9786073135597', 'Hasta no verte Jesús mío', 0, 4, 'Era', 1969, 'Novela basada en testimonios.'],
      ['9786073150713', 'La región más transparente', 0, 5, 'Alfaguara', 1958, 'Retrato literario de Ciudad de México.'],
      ['9780553293357', 'Fundación', 1, 6, 'Bantam Books', 1951, 'Ciencia ficción sobre el futuro de la humanidad.'],
      ['9780553382563', 'Yo, robot', 1, 6, 'Gnome Press', 1950, 'Relatos clásicos sobre robots.'],
      ['9780544003415', 'El Hobbit', 2, 7, 'George Allen & Unwin', 1937, 'Aventura fantástica en la Tierra Media.'],
      ['9780618640157', 'El señor de los anillos', 2, 7, 'Allen & Unwin', 1954, 'Trilogía de fantasía épica.'],
      ['9780062316097', 'Sapiens', 3, 8, 'Harper', 2011, 'Historia de la humanidad.'],
      ['9780307885159', 'Cosmos', 4, 9, 'Random House', 1980, 'Divulgación sobre el universo y la ciencia.'],
      ['9780132350884', 'Clean Code', 5, 10, 'Prentice Hall', 2008, 'Buenas prácticas para escribir software.'],
      ['9780134494166', 'Clean Architecture', 5, 10, 'Prentice Hall', 2017, 'Principios de arquitectura de software.'],
      ['9786073150126', 'Aura', 0, 5, 'Era', 1962, 'Novela breve de Carlos Fuentes.'],
      ['9780156012195', 'El principito', 7, 11, 'Reynal & Hitchcock', 1943, 'Relato filosófico ilustrado.'],
      ['9786075278218', 'El llano en llamas', 0, 2, 'Fondo de Cultura Económica', 1953, 'Colección de cuentos mexicanos.'],
      ['9788497592208', 'Crónicas marcianas', 1, 6, 'Minotauro', 1950, 'Relatos de colonización de Marte.'],
      ['9786073129353', 'La ciudad y los perros', 0, 0, 'Seix Barral', 1963, 'Novela sobre la vida militar escolar.'],
      ['9786073901127', 'Breves respuestas a las grandes preguntas', 4, 9, 'Crítica', 2018, 'Preguntas fundamentales sobre ciencia y universo.']
    ] as const;

    const bookIds: number[] = [];

    for (const [isbn, title, categoryIndex, authorIndex, publisher, year, description] of bookData) {
      const categoryId = categoryIds[categoryIndex];
      const authorId = authorIds[authorIndex];

      if (categoryId === undefined || authorId === undefined) {
        throw new Error(
          `No se encontró la categoría o el autor para el libro ${title}.`
        );
      }

      bookIds.push(
        await ensureBook(connection, {
          isbn,
          title,
          categoryId,
          publisher,
          year,
          description,
          authorId
        })
      );
    }

    const copyIds: number[] = [];

    for (let i = 0; i < bookIds.length; i++) {
      const bookId = bookIds[i];

      if (bookId === undefined) {
        throw new Error(`No se encontró el libro en la posición ${i}.`);
      }

      for (let copy = 1; copy <= 2; copy++) {
        copyIds.push(
          await ensureCopy(
            connection,
            bookId,
            `DEMO-${String(i + 1).padStart(3, '0')}-${copy}`,
            'available'
          )
        );
      }
    }

    const copyByCode = async (code: string): Promise<number> => {
      const id = await oneId(
        connection,
        'SELECT id FROM book_copies WHERE copy_code=?',
        [code]
      );

      if (id === null) {
        throw new Error(`No se encontró el ejemplar ${code}`);
      }

      return id;
    };

    // Préstamos activos, vencidos, devueltos, parciales y cancelados para probar filtros y métricas.
    const scenarios = [
      { n: 'DEMO-LOAN-001', client: 0, days: -3, status: 'active', copy: 'DEMO-001-1', due: 11, detail: 'active' },
      { n: 'DEMO-LOAN-002', client: 1, days: -20, status: 'active', copy: 'DEMO-002-1', due: -6, detail: 'active' },
      { n: 'DEMO-LOAN-003', client: 2, days: -5, status: 'active', copy: 'DEMO-003-1', due: 9, detail: 'active' },
      { n: 'DEMO-LOAN-004', client: 3, days: -12, status: 'active', copy: 'DEMO-004-1', due: 2, detail: 'active' },
      { n: 'DEMO-LOAN-005', client: 4, days: -1, status: 'active', copy: 'DEMO-005-1', due: 13, detail: 'active' },
      { n: 'DEMO-LOAN-006', client: 5, days: -35, status: 'returned', copy: 'DEMO-006-1', due: -21, detail: 'returned' },
      { n: 'DEMO-LOAN-007', client: 6, days: -25, status: 'returned', copy: 'DEMO-007-1', due: -11, detail: 'returned' },
      { n: 'DEMO-LOAN-008', client: 7, days: -8, status: 'partially_returned', copy: 'DEMO-008-1', due: 6, detail: 'returned' },
      { n: 'DEMO-LOAN-009', client: 8, days: -8, status: 'active', copy: 'DEMO-009-1', due: 6, detail: 'active' },
      { n: 'DEMO-LOAN-010', client: 9, days: -15, status: 'cancelled', copy: 'DEMO-010-1', due: -1, detail: 'cancelled' }
    ] as const;

    const detailIds: Record<string, number> = {};

    for (const scenario of scenarios) {
      const clientId = clientIds[scenario.client];

      if (clientId === undefined) {
        throw new Error(
          `No se encontró el cliente del préstamo ${scenario.n}.`
        );
      }

      const loanId = await ensureLoan(
        connection,
        scenario.n,
        clientId,
        adminId,
        dateOffset(scenario.days),
        scenario.status,
        'Préstamo de demostración para validar el módulo de circulación.'
      );

      const copyId = await copyByCode(scenario.copy);
      const returnedAt =
        scenario.detail === 'returned' ? dateOffset(-2) : null;

      const detailId = await ensureLoanDetail(
        connection,
        loanId,
        copyId,
        dateOffset(scenario.due),
        scenario.detail,
        returnedAt
      );

      detailIds[scenario.n] = detailId;

      if (scenario.detail === 'active') {
        await connection.execute(
          'INSERT INTO active_copy_loans (copy_id,loan_detail_id) VALUES (?,?) ON DUPLICATE KEY UPDATE loan_detail_id=VALUES(loan_detail_id)',
          [copyId, detailId]
        );

        await connection.execute(
          "UPDATE book_copies SET status='on_loan' WHERE id=?",
          [copyId]
        );

        await ensureMovement(
          connection,
          copyId,
          detailId,
          adminId,
          'loaned',
          'available',
          'on_loan',
          `Préstamo de prueba ${scenario.n}`,
          dateOffset(scenario.days)
        );
      } else {
        await connection.execute(
          'DELETE FROM active_copy_loans WHERE copy_id=?',
          [copyId]
        );

        await connection.execute(
          "UPDATE book_copies SET status='available' WHERE id=?",
          [copyId]
        );
      }

      if (scenario.detail === 'returned') {
        const existingReturn = await oneId(
          connection,
          'SELECT id FROM returns WHERE loan_detail_id=?',
          [detailId]
        );

        if (existingReturn === null) {
          if (returnedAt === null) {
            throw new Error(
              `No se encontró la fecha de devolución del préstamo ${scenario.n}.`
            );
          }

          await connection.execute(
            'INSERT INTO returns (loan_detail_id,received_by,returned_at,copy_condition,observations) VALUES (?,?,?,?,?)',
            [
              detailId,
              adminId,
              dateSql(returnedAt),
              'good',
              'Devolución de prueba registrada.'
            ]
          );
        }

        if (returnedAt === null) {
          throw new Error(
            `No se encontró la fecha de devolución del préstamo ${scenario.n}.`
          );
        }

        await ensureMovement(
          connection,
          copyId,
          detailId,
          adminId,
          'returned',
          'on_loan',
          'available',
          `Devolución de prueba ${scenario.n}`,
          returnedAt
        );
      }

      if (scenario.detail === 'cancelled') {
        await connection.execute(
          "UPDATE book_copies SET status='available' WHERE id=?",
          [copyId]
        );
      }
    }

    // Un préstamo parcial tiene un detalle devuelto y otro todavía activo.
    const partialLoanId = await oneId(
      connection,
      'SELECT id FROM loans WHERE loan_number=?',
      ['DEMO-LOAN-008']
    );

    if (partialLoanId !== null) {
      const secondCopy = await copyByCode('DEMO-008-2');

      const secondDetail = await ensureLoanDetail(
        connection,
        partialLoanId,
        secondCopy,
        dateOffset(6),
        'active',
        null
      );

      await connection.execute(
        'INSERT INTO active_copy_loans (copy_id,loan_detail_id) VALUES (?,?) ON DUPLICATE KEY UPDATE loan_detail_id=VALUES(loan_detail_id)',
        [secondCopy, secondDetail]
      );

      await connection.execute(
        "UPDATE book_copies SET status='on_loan' WHERE id=?",
        [secondCopy]
      );
    }

    // Un ejemplar dañado y otro en mantenimiento para los filtros del inventario.
    const damagedCopy = await copyByCode('DEMO-011-2');

    await connection.execute(
      "UPDATE book_copies SET status='damaged',condition_notes='Lomo deteriorado (dato de prueba).' WHERE id=?",
      [damagedCopy]
    );

    await ensureMovement(
      connection,
      damagedCopy,
      null,
      adminId,
      'marked_damaged',
      'available',
      'damaged',
      'Ejemplar de prueba marcado como dañado.',
      dateOffset(-4)
    );

    const maintenanceCopy = await copyByCode('DEMO-012-2');

    await connection.execute(
      "UPDATE book_copies SET status='maintenance',condition_notes='En reparación (dato de prueba).' WHERE id=?",
      [maintenanceCopy]
    );

    await ensureMovement(
      connection,
      maintenanceCopy,
      null,
      adminId,
      'sent_to_maintenance',
      'available',
      'maintenance',
      'Ejemplar de prueba enviado a mantenimiento.',
      dateOffset(-3)
    );

    // Multa pendiente por el préstamo vencido y un pago parcial en otra multa de prueba.
    const overdueDetail = requireDetailId(detailIds, 'DEMO-LOAN-002');

    const [fineRows] = await connection.execute<
      (RowDataPacket & { id: number })[]
    >(
      'SELECT id FROM fines WHERE loan_detail_id=?',
      [overdueDetail]
    );

    let fineId = fineRows[0]?.id;

    if (fineId === undefined) {
      const [result] = await connection.execute<ResultSetHeader>(
        'INSERT INTO fines (loan_detail_id,amount,daily_rate_snapshot,grace_days_snapshot,days_overdue,calculated_through,status) VALUES (?,?,?,?,?,?,?)',
        [
          overdueDetail,
          '30.00',
          '5.00',
          0,
          6,
          dateSql(now),
          'pending'
        ]
      );

      fineId = result.insertId;
    }

    const partialDetail = requireDetailId(detailIds, 'DEMO-LOAN-007');

    const [fine2Rows] = await connection.execute<
      (RowDataPacket & { id: number })[]
    >(
      'SELECT id FROM fines WHERE loan_detail_id=?',
      [partialDetail]
    );

    let fine2Id = fine2Rows[0]?.id;

    if (fine2Id === undefined) {
      const [result] = await connection.execute<ResultSetHeader>(
        'INSERT INTO fines (loan_detail_id,amount,daily_rate_snapshot,grace_days_snapshot,days_overdue,calculated_through,status) VALUES (?,?,?,?,?,?,?)',
        [
          partialDetail,
          '50.00',
          '5.00',
          0,
          10,
          dateSql(now),
          'partially_paid'
        ]
      );

      fine2Id = result.insertId;
    }

    const existingPayment = await oneId(
      connection,
      'SELECT id FROM fine_payments WHERE fine_id=? AND reference=?',
      [fine2Id, 'DEMO-PAY-001']
    );

    if (existingPayment === null) {
      await connection.execute(
        'INSERT INTO fine_payments (fine_id,received_by,amount,payment_method,reference,notes,paid_at) VALUES (?,?,?,?,?,?,?)',
        [
          fine2Id,
          adminId,
          '20.00',
          'cash',
          'DEMO-PAY-001',
          'Pago parcial de demostración.',
          dateSql(dateOffset(-1))
        ]
      );
    }

    // Multa pagada para probar el estado paid y su historial de pagos.
    const paidDetail = requireDetailId(detailIds, 'DEMO-LOAN-006');

    let paidFineId = await oneId(
      connection,
      'SELECT id FROM fines WHERE loan_detail_id=?',
      [paidDetail]
    );

    if (paidFineId === null) {
      const [result] = await connection.execute<ResultSetHeader>(
        'INSERT INTO fines (loan_detail_id,amount,daily_rate_snapshot,grace_days_snapshot,days_overdue,calculated_through,status) VALUES (?,?,?,?,?,?,?)',
        [
          paidDetail,
          '95.00',
          '5.00',
          0,
          19,
          dateSql(now),
          'paid'
        ]
      );

      paidFineId = result.insertId;
    }

    const paidPayment = await oneId(
      connection,
      'SELECT id FROM fine_payments WHERE fine_id=? AND reference=?',
      [paidFineId, 'DEMO-PAY-PAID']
    );

    if (paidPayment === null) {
      await connection.execute(
        'INSERT INTO fine_payments (fine_id,received_by,amount,payment_method,reference,notes,paid_at) VALUES (?,?,?,?,?,?,?)',
        [
          paidFineId,
          adminId,
          '95.00',
          'card',
          'DEMO-PAY-PAID',
          'Liquidación de multa de prueba.',
          dateSql(dateOffset(-2))
        ]
      );
    }

    // Multa condonada para probar la operación administrativa de condonación.
    const waivedDetail = requireDetailId(detailIds, 'DEMO-LOAN-008');

    const waivedFine = await oneId(
      connection,
      'SELECT id FROM fines WHERE loan_detail_id=?',
      [waivedDetail]
    );

    if (waivedFine === null) {
      await connection.execute(
        'INSERT INTO fines (loan_detail_id,amount,daily_rate_snapshot,grace_days_snapshot,days_overdue,calculated_through,status,waived_by,waived_at,waiver_reason) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [
          waivedDetail,
          '25.00',
          '5.00',
          0,
          5,
          dateSql(now),
          'waived',
          adminId,
          dateSql(dateOffset(-1)),
          'Condonación registrada como dato de demostración.'
        ]
      );
    }

    const settingValues: Array<
      [string, string | number | boolean, string]
    > = [
        ['loan_duration_days', 14, 'Duración estándar de préstamo en días.'],
        ['max_active_loans_per_client', 5, 'Máximo de ejemplares activos por cliente.'],
        ['fine_enabled', true, 'Habilita el cálculo de multas.'],
        ['fine_calculation_mode', 'daily_until_return', 'Cálculo diario de multas.'],
        ['fine_currency', 'MXN', 'Moneda de la biblioteca.'],
        ['fine_daily_rate', 5, 'Tarifa diaria de prueba en MXN.'],
        ['fine_grace_days', 0, 'Días de tolerancia.'],
        ['fine_max_amount', 500, 'Importe máximo de multa en MXN.']
      ];

    for (const [key, value, description] of settingValues) {
      await connection.execute(
        'INSERT INTO library_settings (setting_key,setting_value,description,updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),description=VALUES(description),updated_by=VALUES(updated_by)',
        [
          key,
          JSON.stringify(value),
          description,
          adminId
        ]
      );
    }

    const auditSamples = [
      ['CREATE', 'client', String(clientIds[0]), { email: 'ana.martinez@demo.local' }],
      ['CREATE', 'book', String(bookIds[0]), { title: 'Cien años de soledad' }],
      ['CREATE', 'loan', 'DEMO-LOAN-001', { status: 'active' }],
      ['RETURN', 'loan', 'DEMO-LOAN-006', { status: 'returned' }],
      ['PAY_FINE', 'fine', String(fine2Id), { amount: '20.00' }]
    ] as const;

    for (const [action, entityType, entityId, afterData] of auditSamples) {
      const exists = await oneId(
        connection,
        'SELECT id FROM audit_logs WHERE action=? AND entity_type=? AND entity_id=? LIMIT 1',
        [action, entityType, entityId]
      );

      if (exists === null) {
        await connection.execute(
          'INSERT INTO audit_logs (administrator_id,action,entity_type,entity_id,after_data,ip_address,user_agent,source) VALUES (?,?,?,?,?,?,?,?)',
          [
            adminId,
            action,
            entityType,
            entityId,
            JSON.stringify(afterData),
            '127.0.0.1',
            'Biblioteca Digital Demo Seeder',
            'system'
          ]
        );
      }
    }

    await connection.commit();

    console.info('Seed de demostración completado.');
    console.info('Administrador: admin.demo@biblioteca.local');
    console.info('Contraseña: BibliotecaDemo2026!');
    console.info(
      'Datos: 3 administradores, 15 clientes, 8 categorías, 12 autores, 20 libros, 40 ejemplares y registros de circulación, multas, pagos, configuración y auditoría.'
    );
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await mysqlPool.end();
  }
}

void main().catch((error: unknown) => {
  console.error('No se pudo ejecutar el seed de demostración:', error);
  process.exitCode = 1;
  void mysqlPool.end();
});
