import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';

const id = (name = 'id') => int(name, { unsigned: true }).autoincrement().primaryKey();
const createdAt = () => timestamp('created_at').defaultNow().notNull();
const updatedAt = () => timestamp('updated_at').defaultNow().onUpdateNow().notNull();

export const administrators = mysqlTable('administrators', {
  id: id(),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  email: varchar('email', { length: 190 }).notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  phone: varchar('phone', { length: 30 }),
  status: mysqlEnum('status', ['active', 'inactive', 'locked']).default('active').notNull(),
  lastLoginAt: datetime('last_login_at'),
  passwordChangedAt: datetime('password_changed_at'),
  deletedAt: datetime('deleted_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_administrators_email').on(table.email), index('idx_administrators_status').on(table.status)]);

export const roles = mysqlTable('roles', {
  id: id(),
  code: varchar('code', { length: 60 }).notNull(),
  name: varchar('name', { length: 100 }).notNull(),
  description: varchar('description', { length: 255 }),
  isSystem: boolean('is_system').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_roles_code').on(table.code), uniqueIndex('uq_roles_name').on(table.name)]);

export const permissions = mysqlTable('permissions', {
  id: id(),
  code: varchar('code', { length: 100 }).notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  description: varchar('description', { length: 255 }),
  module: varchar('module', { length: 60 }).notNull(),
  createdAt: createdAt()
}, (table) => [uniqueIndex('uq_permissions_code').on(table.code), index('idx_permissions_module').on(table.module)]);

export const administratorRoles = mysqlTable('administrator_roles', {
  administratorId: int('administrator_id', { unsigned: true }).notNull().references(() => administrators.id, { onDelete: 'cascade' }),
  roleId: int('role_id', { unsigned: true }).notNull().references(() => roles.id, { onDelete: 'cascade' }),
  assignedBy: int('assigned_by', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  assignedAt: timestamp('assigned_at').defaultNow().notNull()
}, (table) => [primaryKey({ columns: [table.administratorId, table.roleId] }), index('idx_administrator_roles_role').on(table.roleId)]);

export const rolePermissions = mysqlTable('role_permissions', {
  roleId: int('role_id', { unsigned: true }).notNull().references(() => roles.id, { onDelete: 'cascade' }),
  permissionId: int('permission_id', { unsigned: true }).notNull().references(() => permissions.id, { onDelete: 'cascade' }),
  grantedAt: timestamp('granted_at').defaultNow().notNull()
}, (table) => [primaryKey({ columns: [table.roleId, table.permissionId] }), index('idx_role_permissions_permission').on(table.permissionId)]);

export const clients = mysqlTable('clients', {
  id: id(),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  email: varchar('email', { length: 190 }),
  phone: varchar('phone', { length: 30 }),
  address: varchar('address', { length: 500 }),
  status: mysqlEnum('status', ['active', 'inactive', 'blocked']).default('active').notNull(),
  notes: text('notes'),
  deletedAt: datetime('deleted_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_clients_email').on(table.email), index('idx_clients_name').on(table.lastName, table.firstName), index('idx_clients_status').on(table.status)]);

export const categories = mysqlTable('categories', {
  id: id(),
  name: varchar('name', { length: 120 }).notNull(),
  slug: varchar('slug', { length: 140 }).notNull(),
  description: text('description'),
  isActive: boolean('is_active').default(true).notNull(),
  deletedAt: datetime('deleted_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_categories_slug').on(table.slug), index('idx_categories_active').on(table.isActive)]);

export const authors = mysqlTable('authors', {
  id: id(),
  firstName: varchar('first_name', { length: 120 }).notNull(),
  lastName: varchar('last_name', { length: 120 }).notNull(),
  biography: text('biography'),
  birthDate: datetime('birth_date'),
  deathDate: datetime('death_date'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [index('idx_authors_name').on(table.lastName, table.firstName)]);

export const books = mysqlTable('books', {
  id: id(),
  categoryId: int('category_id', { unsigned: true }).references(() => categories.id, { onDelete: 'set null' }),
  isbn: varchar('isbn', { length: 20 }),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  publisher: varchar('publisher', { length: 180 }),
  publicationYear: int('publication_year', { unsigned: true }),
  language: varchar('language', { length: 60 }),
  coverUrl: varchar('cover_url', { length: 1000 }),
  status: mysqlEnum('status', ['active', 'inactive']).default('active').notNull(),
  deletedAt: datetime('deleted_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_books_isbn').on(table.isbn), index('idx_books_title').on(table.title), index('idx_books_category').on(table.categoryId), index('idx_books_status').on(table.status)]);

export const bookAuthors = mysqlTable('book_authors', {
  bookId: int('book_id', { unsigned: true }).notNull().references(() => books.id, { onDelete: 'cascade' }),
  authorId: int('author_id', { unsigned: true }).notNull().references(() => authors.id, { onDelete: 'restrict' }),
  authorOrder: int('author_order', { unsigned: true }).default(1).notNull()
}, (table) => [primaryKey({ columns: [table.bookId, table.authorId] }), index('idx_book_authors_author').on(table.authorId)]);

export const bookCopies = mysqlTable('book_copies', {
  id: id(),
  bookId: int('book_id', { unsigned: true }).notNull().references(() => books.id, { onDelete: 'restrict' }),
  copyCode: varchar('copy_code', { length: 80 }).notNull(),
  acquisitionDate: datetime('acquisition_date'),
  acquisitionPrice: decimal('acquisition_price', { precision: 10, scale: 2 }),
  status: mysqlEnum('status', ['available', 'on_loan', 'damaged', 'lost', 'maintenance']).default('available').notNull(),
  conditionNotes: text('condition_notes'),
  deletedAt: datetime('deleted_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_book_copies_code').on(table.copyCode), index('idx_book_copies_book').on(table.bookId), index('idx_book_copies_status').on(table.status), check('chk_book_copies_acquisition_price', sql`${table.acquisitionPrice} IS NULL OR ${table.acquisitionPrice} >= 0`)]);

export const loans = mysqlTable('loans', {
  id: id(),
  loanNumber: varchar('loan_number', { length: 40 }).notNull(),
  clientId: int('client_id', { unsigned: true }).notNull().references(() => clients.id, { onDelete: 'restrict' }),
  createdBy: int('created_by', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  loanDate: datetime('loan_date').notNull(),
  status: mysqlEnum('status', ['active', 'partially_returned', 'returned', 'cancelled']).default('active').notNull(),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_loans_number').on(table.loanNumber), index('idx_loans_client').on(table.clientId), index('idx_loans_status').on(table.status), index('idx_loans_date').on(table.loanDate)]);

export const loanDetails = mysqlTable('loan_details', {
  id: id(),
  loanId: int('loan_id', { unsigned: true }).notNull().references(() => loans.id, { onDelete: 'restrict' }),
  copyId: int('copy_id', { unsigned: true }).notNull().references(() => bookCopies.id, { onDelete: 'restrict' }),
  dueAt: datetime('due_at').notNull(),
  status: mysqlEnum('status', ['active', 'returned', 'lost', 'cancelled']).default('active').notNull(),
  returnedAt: datetime('returned_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [index('idx_loan_details_loan').on(table.loanId), index('idx_loan_details_copy').on(table.copyId), uniqueIndex('uq_loan_details_copy_id').on(table.copyId, table.id), index('idx_loan_details_due_status').on(table.status, table.dueAt)]);

// Esta tabla funciona como bloqueo relacional: copy_id es PK, por lo que un ejemplar
// no puede estar asociado a dos préstamos activos simultáneamente.
export const activeCopyLoans = mysqlTable('active_copy_loans', {
  copyId: int('copy_id', { unsigned: true }).primaryKey().references(() => bookCopies.id, { onDelete: 'restrict' }),
  loanDetailId: int('loan_detail_id', { unsigned: true }).notNull().references(() => loanDetails.id, { onDelete: 'cascade' }),
  activatedAt: timestamp('activated_at').defaultNow().notNull()
}, (table) => [uniqueIndex('uq_active_copy_loan_detail').on(table.loanDetailId), foreignKey({ name: 'fk_active_copy_loans_matching_detail', columns: [table.copyId, table.loanDetailId], foreignColumns: [loanDetails.copyId, loanDetails.id] }).onDelete('cascade')]);

export const returns = mysqlTable('returns', {
  id: id(),
  loanDetailId: int('loan_detail_id', { unsigned: true }).notNull().references(() => loanDetails.id, { onDelete: 'restrict' }),
  receivedBy: int('received_by', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  returnedAt: datetime('returned_at').notNull(),
  copyCondition: mysqlEnum('copy_condition', ['good', 'damaged', 'lost']).default('good').notNull(),
  observations: text('observations'),
  createdAt: createdAt()
}, (table) => [uniqueIndex('uq_returns_loan_detail').on(table.loanDetailId), index('idx_returns_returned_at').on(table.returnedAt)]);

export const copyMovements = mysqlTable('copy_movements', {
  id: id(),
  copyId: int('copy_id', { unsigned: true }).notNull().references(() => bookCopies.id, { onDelete: 'restrict' }),
  loanDetailId: int('loan_detail_id', { unsigned: true }).references(() => loanDetails.id, { onDelete: 'set null' }),
  administratorId: int('administrator_id', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  movementType: mysqlEnum('movement_type', ['registered', 'loaned', 'returned', 'sent_to_maintenance', 'marked_damaged', 'marked_lost', 'repaired', 'status_adjustment']).notNull(),
  previousStatus: varchar('previous_status', { length: 30 }),
  newStatus: varchar('new_status', { length: 30 }),
  notes: text('notes'),
  movedAt: datetime('moved_at').notNull(),
  createdAt: createdAt()
}, (table) => [index('idx_copy_movements_copy_date').on(table.copyId, table.movedAt), index('idx_copy_movements_type').on(table.movementType)]);

export const fines = mysqlTable('fines', {
  id: id(),
  loanDetailId: int('loan_detail_id', { unsigned: true }).notNull().references(() => loanDetails.id, { onDelete: 'restrict' }),
  amount: decimal('amount', { precision: 10, scale: 2 }).default('0.00').notNull(),
  dailyRateSnapshot: decimal('daily_rate_snapshot', { precision: 10, scale: 2 }).notNull(),
  graceDaysSnapshot: int('grace_days_snapshot', { unsigned: true }).default(0).notNull(),
  daysOverdue: int('days_overdue', { unsigned: true }).default(0).notNull(),
  calculatedThrough: datetime('calculated_through'),
  status: mysqlEnum('status', ['pending', 'partially_paid', 'paid', 'waived']).default('pending').notNull(),
  waivedBy: int('waived_by', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  waivedAt: datetime('waived_at'),
  waiverReason: varchar('waiver_reason', { length: 500 }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex('uq_fines_loan_detail').on(table.loanDetailId), index('idx_fines_status').on(table.status), check('chk_fines_amount', sql`${table.amount} >= 0`), check('chk_fines_daily_rate', sql`${table.dailyRateSnapshot} >= 0`)]);

export const finePayments = mysqlTable('fine_payments', {
  id: id(),
  fineId: int('fine_id', { unsigned: true }).notNull().references(() => fines.id, { onDelete: 'restrict' }),
  receivedBy: int('received_by', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
  paymentMethod: mysqlEnum('payment_method', ['cash', 'card', 'bank_transfer', 'other']).notNull(),
  reference: varchar('reference', { length: 120 }),
  notes: varchar('notes', { length: 500 }),
  paidAt: datetime('paid_at').notNull(),
  createdAt: createdAt()
}, (table) => [index('idx_fine_payments_fine').on(table.fineId), index('idx_fine_payments_paid_at').on(table.paidAt), check('chk_fine_payments_amount', sql`${table.amount} > 0`)]);

export const librarySettings = mysqlTable('library_settings', {
  settingKey: varchar('setting_key', { length: 100 }).primaryKey(),
  settingValue: json('setting_value').notNull(),
  description: varchar('description', { length: 255 }),
  updatedBy: int('updated_by', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  updatedAt: updatedAt()
});

export const auditLogs = mysqlTable('audit_logs', {
  id: id(),
  administratorId: int('administrator_id', { unsigned: true }).references(() => administrators.id, { onDelete: 'set null' }),
  action: varchar('action', { length: 100 }).notNull(),
  entityType: varchar('entity_type', { length: 100 }).notNull(),
  entityId: varchar('entity_id', { length: 100 }),
  beforeData: json('before_data'),
  afterData: json('after_data'),
  ipAddress: varchar('ip_address', { length: 45 }),
  userAgent: varchar('user_agent', { length: 500 }),
  source: mysqlEnum('source', ['web', 'api', 'ai', 'system']).default('web').notNull(),
  createdAt: createdAt()
}, (table) => [index('idx_audit_logs_admin_date').on(table.administratorId, table.createdAt), index('idx_audit_logs_entity').on(table.entityType, table.entityId), index('idx_audit_logs_action_date').on(table.action, table.createdAt)]);

// ---------------------------------------------------------------------------
// Etapa 7: asistente IA (conversaciones, mensajes y acciones pendientes de confirmación)
// ---------------------------------------------------------------------------
export const aiConversations = mysqlTable('ai_conversations', {
  id: id(),
  administratorId: int('administrator_id', { unsigned: true }).notNull().references(() => administrators.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 150 }),
  status: mysqlEnum('status', ['active', 'archived']).default('active').notNull(),
  lastMessageAt: datetime('last_message_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [index('idx_ai_conversations_admin').on(table.administratorId, table.status, table.lastMessageAt)]);

export const aiMessages = mysqlTable('ai_messages', {
  id: id(),
  conversationId: int('conversation_id', { unsigned: true }).notNull().references(() => aiConversations.id, { onDelete: 'cascade' }),
  role: mysqlEnum('role', ['user', 'assistant']).notNull(),
  content: text('content').notNull(),
  metadata: json('metadata'),
  createdAt: createdAt()
}, (table) => [index('idx_ai_messages_conversation').on(table.conversationId, table.id)]);

export const aiPendingActions = mysqlTable('ai_pending_actions', {
  id: id(),
  conversationId: int('conversation_id', { unsigned: true }).notNull().references(() => aiConversations.id, { onDelete: 'cascade' }),
  administratorId: int('administrator_id', { unsigned: true }).notNull().references(() => administrators.id, { onDelete: 'cascade' }),
  actionType: varchar('action_type', { length: 60 }).notNull(),
  payload: json('payload').notNull(),
  payloadHash: varchar('payload_hash', { length: 64 }).notNull(),
  summary: varchar('summary', { length: 500 }).notNull(),
  preview: json('preview'),
  requiredPermission: varchar('required_permission', { length: 100 }).notNull(),
  status: mysqlEnum('status', ['pending', 'confirmed', 'executed', 'cancelled', 'expired', 'failed']).default('pending').notNull(),
  expiresAt: datetime('expires_at').notNull(),
  resolvedAt: datetime('resolved_at'),
  resultData: json('result_data'),
  errorMessage: varchar('error_message', { length: 500 }),
  createdAt: createdAt()
}, (table) => [index('idx_ai_pending_conversation').on(table.conversationId, table.status), index('idx_ai_pending_admin').on(table.administratorId, table.status, table.expiresAt)]);
