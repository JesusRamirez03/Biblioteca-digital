CREATE TABLE `administrators` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL,
  `email` varchar(190) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `phone` varchar(30),
  `status` enum('active','inactive','locked') NOT NULL DEFAULT 'active',
  `last_login_at` datetime,
  `password_changed_at` datetime,
  `deleted_at` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `administrators_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_administrators_email` UNIQUE(`email`),
  KEY `idx_administrators_status` (`status`)
);
--> statement-breakpoint

CREATE TABLE `roles` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `code` varchar(60) NOT NULL,
  `name` varchar(100) NOT NULL,
  `description` varchar(255),
  `is_system` boolean NOT NULL DEFAULT false,
  `is_active` boolean NOT NULL DEFAULT true,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `roles_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_roles_code` UNIQUE(`code`),
  CONSTRAINT `uq_roles_name` UNIQUE(`name`)
);
--> statement-breakpoint

CREATE TABLE `permissions` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `code` varchar(100) NOT NULL,
  `name` varchar(120) NOT NULL,
  `description` varchar(255),
  `module` varchar(60) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `permissions_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_permissions_code` UNIQUE(`code`),
  KEY `idx_permissions_module` (`module`)
);
--> statement-breakpoint

CREATE TABLE `clients` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL,
  `email` varchar(190),
  `phone` varchar(30),
  `address` varchar(500),
  `status` enum('active','inactive','blocked') NOT NULL DEFAULT 'active',
  `notes` text,
  `deleted_at` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `clients_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_clients_email` UNIQUE(`email`),
  KEY `idx_clients_name` (`last_name`, `first_name`),
  KEY `idx_clients_status` (`status`)
);
--> statement-breakpoint

CREATE TABLE `categories` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `name` varchar(120) NOT NULL,
  `slug` varchar(140) NOT NULL,
  `description` text,
  `is_active` boolean NOT NULL DEFAULT true,
  `deleted_at` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `categories_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_categories_slug` UNIQUE(`slug`),
  KEY `idx_categories_active` (`is_active`)
);
--> statement-breakpoint

CREATE TABLE `authors` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `first_name` varchar(120) NOT NULL,
  `last_name` varchar(120) NOT NULL,
  `biography` text,
  `birth_date` datetime,
  `death_date` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `authors_id` PRIMARY KEY(`id`),
  KEY `idx_authors_name` (`last_name`, `first_name`)
);
--> statement-breakpoint

CREATE TABLE `books` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `category_id` int unsigned,
  `isbn` varchar(20),
  `title` varchar(255) NOT NULL,
  `description` text,
  `publisher` varchar(180),
  `publication_year` int unsigned,
  `language` varchar(60),
  `cover_url` varchar(1000),
  `status` enum('active','inactive') NOT NULL DEFAULT 'active',
  `deleted_at` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `books_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_books_isbn` UNIQUE(`isbn`),
  CONSTRAINT `fk_books_category` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE SET NULL,
  KEY `idx_books_title` (`title`),
  KEY `idx_books_category` (`category_id`),
  KEY `idx_books_status` (`status`)
);
--> statement-breakpoint

CREATE TABLE `book_authors` (
  `book_id` int unsigned NOT NULL,
  `author_id` int unsigned NOT NULL,
  `author_order` int unsigned NOT NULL DEFAULT 1,
  CONSTRAINT `pk_book_authors` PRIMARY KEY(`book_id`, `author_id`),
  CONSTRAINT `fk_book_authors_book` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_book_authors_author` FOREIGN KEY (`author_id`) REFERENCES `authors`(`id`) ON DELETE RESTRICT,
  KEY `idx_book_authors_author` (`author_id`)
);
--> statement-breakpoint

CREATE TABLE `book_copies` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `book_id` int unsigned NOT NULL,
  `copy_code` varchar(80) NOT NULL,
  `acquisition_date` datetime,
  `acquisition_price` decimal(10,2),
  `status` enum('available','on_loan','damaged','lost','maintenance') NOT NULL DEFAULT 'available',
  `condition_notes` text,
  `deleted_at` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `book_copies_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_book_copies_code` UNIQUE(`copy_code`),
  CONSTRAINT `fk_book_copies_book` FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_book_copies_acquisition_price` CHECK (`acquisition_price` IS NULL OR `acquisition_price` >= 0),
  KEY `idx_book_copies_book` (`book_id`),
  KEY `idx_book_copies_status` (`status`)
);
--> statement-breakpoint

CREATE TABLE `administrator_roles` (
  `administrator_id` int unsigned NOT NULL,
  `role_id` int unsigned NOT NULL,
  `assigned_by` int unsigned,
  `assigned_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `pk_administrator_roles` PRIMARY KEY(`administrator_id`, `role_id`),
  CONSTRAINT `fk_administrator_roles_administrator` FOREIGN KEY (`administrator_id`) REFERENCES `administrators`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_administrator_roles_role` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_administrator_roles_assigned_by` FOREIGN KEY (`assigned_by`) REFERENCES `administrators`(`id`) ON DELETE SET NULL,
  KEY `idx_administrator_roles_role` (`role_id`)
);
--> statement-breakpoint

CREATE TABLE `role_permissions` (
  `role_id` int unsigned NOT NULL,
  `permission_id` int unsigned NOT NULL,
  `granted_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `pk_role_permissions` PRIMARY KEY(`role_id`, `permission_id`),
  CONSTRAINT `fk_role_permissions_role` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_role_permissions_permission` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE CASCADE,
  KEY `idx_role_permissions_permission` (`permission_id`)
);
--> statement-breakpoint

CREATE TABLE `loans` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `loan_number` varchar(40) NOT NULL,
  `client_id` int unsigned NOT NULL,
  `created_by` int unsigned,
  `loan_date` datetime NOT NULL,
  `status` enum('active','partially_returned','returned','cancelled') NOT NULL DEFAULT 'active',
  `notes` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `loans_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_loans_number` UNIQUE(`loan_number`),
  CONSTRAINT `fk_loans_client` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_loans_created_by` FOREIGN KEY (`created_by`) REFERENCES `administrators`(`id`) ON DELETE SET NULL,
  KEY `idx_loans_client` (`client_id`),
  KEY `idx_loans_status` (`status`),
  KEY `idx_loans_date` (`loan_date`)
);
--> statement-breakpoint

CREATE TABLE `loan_details` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `loan_id` int unsigned NOT NULL,
  `copy_id` int unsigned NOT NULL,
  `due_at` datetime NOT NULL,
  `status` enum('active','returned','lost','cancelled') NOT NULL DEFAULT 'active',
  `returned_at` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `loan_details_id` PRIMARY KEY(`id`),
  CONSTRAINT `fk_loan_details_loan` FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_loan_details_copy` FOREIGN KEY (`copy_id`) REFERENCES `book_copies`(`id`) ON DELETE RESTRICT,
  KEY `idx_loan_details_loan` (`loan_id`),
  KEY `idx_loan_details_copy` (`copy_id`),
  UNIQUE KEY `uq_loan_details_copy_id` (`copy_id`, `id`),
  KEY `idx_loan_details_due_status` (`status`, `due_at`)
);
--> statement-breakpoint

CREATE TABLE `active_copy_loans` (
  `copy_id` int unsigned NOT NULL,
  `loan_detail_id` int unsigned NOT NULL,
  `activated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `active_copy_loans_id` PRIMARY KEY(`copy_id`),
  CONSTRAINT `uq_active_copy_loan_detail` UNIQUE(`loan_detail_id`),
  CONSTRAINT `fk_active_copy_loans_copy` FOREIGN KEY (`copy_id`) REFERENCES `book_copies`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_active_copy_loans_detail` FOREIGN KEY (`loan_detail_id`) REFERENCES `loan_details`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_active_copy_loans_matching_detail` FOREIGN KEY (`copy_id`, `loan_detail_id`) REFERENCES `loan_details`(`copy_id`, `id`) ON DELETE CASCADE
);
--> statement-breakpoint

CREATE TABLE `returns` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `loan_detail_id` int unsigned NOT NULL,
  `received_by` int unsigned,
  `returned_at` datetime NOT NULL,
  `copy_condition` enum('good','damaged','lost') NOT NULL DEFAULT 'good',
  `observations` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `returns_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_returns_loan_detail` UNIQUE(`loan_detail_id`),
  CONSTRAINT `fk_returns_loan_detail` FOREIGN KEY (`loan_detail_id`) REFERENCES `loan_details`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_returns_received_by` FOREIGN KEY (`received_by`) REFERENCES `administrators`(`id`) ON DELETE SET NULL,
  KEY `idx_returns_returned_at` (`returned_at`)
);
--> statement-breakpoint

CREATE TABLE `copy_movements` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `copy_id` int unsigned NOT NULL,
  `loan_detail_id` int unsigned,
  `administrator_id` int unsigned,
  `movement_type` enum('registered','loaned','returned','sent_to_maintenance','marked_damaged','marked_lost','repaired','status_adjustment') NOT NULL,
  `previous_status` varchar(30),
  `new_status` varchar(30),
  `notes` text,
  `moved_at` datetime NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `copy_movements_id` PRIMARY KEY(`id`),
  CONSTRAINT `fk_copy_movements_copy` FOREIGN KEY (`copy_id`) REFERENCES `book_copies`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_copy_movements_detail` FOREIGN KEY (`loan_detail_id`) REFERENCES `loan_details`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_copy_movements_administrator` FOREIGN KEY (`administrator_id`) REFERENCES `administrators`(`id`) ON DELETE SET NULL,
  KEY `idx_copy_movements_copy_date` (`copy_id`, `moved_at`),
  KEY `idx_copy_movements_type` (`movement_type`)
);
--> statement-breakpoint

CREATE TABLE `fines` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `loan_detail_id` int unsigned NOT NULL,
  `amount` decimal(10,2) NOT NULL DEFAULT 0.00,
  `daily_rate_snapshot` decimal(10,2) NOT NULL,
  `grace_days_snapshot` int unsigned NOT NULL DEFAULT 0,
  `days_overdue` int unsigned NOT NULL DEFAULT 0,
  `calculated_through` datetime,
  `status` enum('pending','partially_paid','paid','waived') NOT NULL DEFAULT 'pending',
  `waived_by` int unsigned,
  `waived_at` datetime,
  `waiver_reason` varchar(500),
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fines_id` PRIMARY KEY(`id`),
  CONSTRAINT `uq_fines_loan_detail` UNIQUE(`loan_detail_id`),
  CONSTRAINT `fk_fines_loan_detail` FOREIGN KEY (`loan_detail_id`) REFERENCES `loan_details`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_fines_waived_by` FOREIGN KEY (`waived_by`) REFERENCES `administrators`(`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_fines_amount` CHECK (`amount` >= 0),
  CONSTRAINT `chk_fines_daily_rate` CHECK (`daily_rate_snapshot` >= 0),
  KEY `idx_fines_status` (`status`)
);
--> statement-breakpoint

CREATE TABLE `fine_payments` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `fine_id` int unsigned NOT NULL,
  `received_by` int unsigned,
  `amount` decimal(10,2) NOT NULL,
  `payment_method` enum('cash','card','bank_transfer','other') NOT NULL,
  `reference` varchar(120),
  `notes` varchar(500),
  `paid_at` datetime NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fine_payments_id` PRIMARY KEY(`id`),
  CONSTRAINT `fk_fine_payments_fine` FOREIGN KEY (`fine_id`) REFERENCES `fines`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_fine_payments_received_by` FOREIGN KEY (`received_by`) REFERENCES `administrators`(`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_fine_payments_amount` CHECK (`amount` > 0),
  KEY `idx_fine_payments_fine` (`fine_id`),
  KEY `idx_fine_payments_paid_at` (`paid_at`)
);
--> statement-breakpoint

CREATE TABLE `library_settings` (
  `setting_key` varchar(100) NOT NULL,
  `setting_value` json NOT NULL,
  `description` varchar(255),
  `updated_by` int unsigned,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `library_settings_id` PRIMARY KEY(`setting_key`),
  CONSTRAINT `fk_library_settings_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `administrators`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint

CREATE TABLE `audit_logs` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `administrator_id` int unsigned,
  `action` varchar(100) NOT NULL,
  `entity_type` varchar(100) NOT NULL,
  `entity_id` varchar(100),
  `before_data` json,
  `after_data` json,
  `ip_address` varchar(45),
  `user_agent` varchar(500),
  `source` enum('web','api','ai','system') NOT NULL DEFAULT 'web',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`),
  CONSTRAINT `fk_audit_logs_administrator` FOREIGN KEY (`administrator_id`) REFERENCES `administrators`(`id`) ON DELETE SET NULL,
  KEY `idx_audit_logs_admin_date` (`administrator_id`, `created_at`),
  KEY `idx_audit_logs_entity` (`entity_type`, `entity_id`),
  KEY `idx_audit_logs_action_date` (`action`, `created_at`)
);
