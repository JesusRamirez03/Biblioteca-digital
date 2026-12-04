import { relations } from 'drizzle-orm';
import {
  activeCopyLoans, administrators, administratorRoles, auditLogs, authors, bookAuthors,
  bookCopies, books, categories, clients, copyMovements, finePayments, fines,
  loanDetails, loans, permissions, returns, rolePermissions, roles, librarySettings
} from './tables.js';

export const administratorsRelations = relations(administrators, ({ many }) => ({
  roles: many(administratorRoles, { relationName: 'administrator_roles' }), assignedRoles: many(administratorRoles, { relationName: 'role_assigned_by' }), createdLoans: many(loans), receivedReturns: many(returns),
  copyMovements: many(copyMovements), finePayments: many(finePayments), waivedFines: many(fines),
  auditLogs: many(auditLogs), updatedSettings: many(librarySettings)
}));
export const rolesRelations = relations(roles, ({ many }) => ({ administrators: many(administratorRoles), permissions: many(rolePermissions) }));
export const permissionsRelations = relations(permissions, ({ many }) => ({ roles: many(rolePermissions) }));
export const administratorRolesRelations = relations(administratorRoles, ({ one }) => ({
  administrator: one(administrators, { fields: [administratorRoles.administratorId], references: [administrators.id], relationName: 'administrator_roles' }),
  role: one(roles, { fields: [administratorRoles.roleId], references: [roles.id] }),
  assignedByAdministrator: one(administrators, { fields: [administratorRoles.assignedBy], references: [administrators.id], relationName: 'role_assigned_by' })
}));
export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, { fields: [rolePermissions.roleId], references: [roles.id] }),
  permission: one(permissions, { fields: [rolePermissions.permissionId], references: [permissions.id] })
}));
export const clientsRelations = relations(clients, ({ many }) => ({ loans: many(loans) }));
export const categoriesRelations = relations(categories, ({ many }) => ({ books: many(books) }));
export const authorsRelations = relations(authors, ({ many }) => ({ books: many(bookAuthors) }));
export const booksRelations = relations(books, ({ one, many }) => ({
  category: one(categories, { fields: [books.categoryId], references: [categories.id] }),
  authors: many(bookAuthors), copies: many(bookCopies)
}));
export const bookAuthorsRelations = relations(bookAuthors, ({ one }) => ({
  book: one(books, { fields: [bookAuthors.bookId], references: [books.id] }),
  author: one(authors, { fields: [bookAuthors.authorId], references: [authors.id] })
}));
export const bookCopiesRelations = relations(bookCopies, ({ one, many }) => ({
  book: one(books, { fields: [bookCopies.bookId], references: [books.id] }),
  loanDetails: many(loanDetails), movements: many(copyMovements), activeLoan: one(activeCopyLoans)
}));
export const loansRelations = relations(loans, ({ one, many }) => ({
  client: one(clients, { fields: [loans.clientId], references: [clients.id] }),
  creator: one(administrators, { fields: [loans.createdBy], references: [administrators.id] }),
  details: many(loanDetails)
}));
export const loanDetailsRelations = relations(loanDetails, ({ one, many }) => ({
  loan: one(loans, { fields: [loanDetails.loanId], references: [loans.id] }),
  copy: one(bookCopies, { fields: [loanDetails.copyId], references: [bookCopies.id] }),
  returnRecord: one(returns), activeCopyLoan: one(activeCopyLoans), fine: one(fines), movements: many(copyMovements)
}));
export const activeCopyLoansRelations = relations(activeCopyLoans, ({ one }) => ({
  copy: one(bookCopies, { fields: [activeCopyLoans.copyId], references: [bookCopies.id] }),
  loanDetail: one(loanDetails, { fields: [activeCopyLoans.loanDetailId], references: [loanDetails.id] })
}));
export const returnsRelations = relations(returns, ({ one }) => ({
  loanDetail: one(loanDetails, { fields: [returns.loanDetailId], references: [loanDetails.id] }),
  receiver: one(administrators, { fields: [returns.receivedBy], references: [administrators.id] })
}));
export const copyMovementsRelations = relations(copyMovements, ({ one }) => ({
  copy: one(bookCopies, { fields: [copyMovements.copyId], references: [bookCopies.id] }),
  loanDetail: one(loanDetails, { fields: [copyMovements.loanDetailId], references: [loanDetails.id] }),
  administrator: one(administrators, { fields: [copyMovements.administratorId], references: [administrators.id] })
}));
export const finesRelations = relations(fines, ({ one, many }) => ({
  loanDetail: one(loanDetails, { fields: [fines.loanDetailId], references: [loanDetails.id] }),
  payments: many(finePayments), waivedByAdministrator: one(administrators, { fields: [fines.waivedBy], references: [administrators.id] })
}));
export const finePaymentsRelations = relations(finePayments, ({ one }) => ({
  fine: one(fines, { fields: [finePayments.fineId], references: [fines.id] }),
  receiver: one(administrators, { fields: [finePayments.receivedBy], references: [administrators.id] })
}));
export const librarySettingsRelations = relations(librarySettings, ({ one }) => ({
  updater: one(administrators, { fields: [librarySettings.updatedBy], references: [administrators.id] })
}));
export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  administrator: one(administrators, { fields: [auditLogs.administratorId], references: [administrators.id] })
}));
