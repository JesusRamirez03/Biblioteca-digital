CREATE TABLE `ai_conversations` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `administrator_id` int unsigned NOT NULL,
  `title` varchar(150),
  `status` enum('active','archived') NOT NULL DEFAULT 'active',
  `last_message_at` datetime,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `ai_conversations_id` PRIMARY KEY(`id`),
  CONSTRAINT `fk_ai_conversations_administrator` FOREIGN KEY (`administrator_id`) REFERENCES `administrators`(`id`) ON DELETE CASCADE,
  KEY `idx_ai_conversations_admin` (`administrator_id`, `status`, `last_message_at`)
);
--> statement-breakpoint

CREATE TABLE `ai_messages` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `conversation_id` int unsigned NOT NULL,
  `role` enum('user','assistant') NOT NULL,
  `content` text NOT NULL,
  `metadata` json,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `ai_messages_id` PRIMARY KEY(`id`),
  CONSTRAINT `fk_ai_messages_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `ai_conversations`(`id`) ON DELETE CASCADE,
  KEY `idx_ai_messages_conversation` (`conversation_id`, `id`)
);
--> statement-breakpoint

CREATE TABLE `ai_pending_actions` (
  `id` int unsigned AUTO_INCREMENT NOT NULL,
  `conversation_id` int unsigned NOT NULL,
  `administrator_id` int unsigned NOT NULL,
  `action_type` varchar(60) NOT NULL,
  `payload` json NOT NULL,
  `payload_hash` varchar(64) NOT NULL,
  `summary` varchar(500) NOT NULL,
  `preview` json,
  `required_permission` varchar(100) NOT NULL,
  `status` enum('pending','confirmed','executed','cancelled','expired','failed') NOT NULL DEFAULT 'pending',
  `expires_at` datetime NOT NULL,
  `resolved_at` datetime,
  `result_data` json,
  `error_message` varchar(500),
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `ai_pending_actions_id` PRIMARY KEY(`id`),
  CONSTRAINT `fk_ai_pending_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `ai_conversations`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ai_pending_administrator` FOREIGN KEY (`administrator_id`) REFERENCES `administrators`(`id`) ON DELETE CASCADE,
  KEY `idx_ai_pending_conversation` (`conversation_id`, `status`),
  KEY `idx_ai_pending_admin` (`administrator_id`, `status`, `expires_at`)
);
