CREATE TABLE `daily_status_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`status_date` text NOT NULL,
	`status` text NOT NULL,
	`site_name` text,
	`expected_end_time` text,
	`changed_by_user_id` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`changed_by_user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_daily_status_history_user_created` ON `daily_status_history` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `daily_statuses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`status_date` text NOT NULL,
	`status` text NOT NULL,
	`site_name` text,
	`expected_end_time` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_daily_statuses_user_date` ON `daily_statuses` (`user_id`,`status_date`);--> statement-breakpoint
CREATE INDEX `idx_daily_statuses_date_status` ON `daily_statuses` (`status_date`,`status`);--> statement-breakpoint
CREATE TABLE `fms_companies` (
	`id` integer PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fms_companies_code_unique` ON `fms_companies` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `fms_companies_name_unique` ON `fms_companies` (`name`);--> statement-breakpoint
CREATE TABLE `fms_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_fms_sessions_user` ON `fms_sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `fms_users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`login_id` text NOT NULL,
	`password_hash` text NOT NULL,
	`password_salt` text NOT NULL,
	`company_id` integer NOT NULL,
	`role` text DEFAULT 'EMPLOYEE' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `fms_companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fms_users_login_id_unique` ON `fms_users` (`login_id`);--> statement-breakpoint
CREATE INDEX `idx_fms_users_company_active` ON `fms_users` (`company_id`,`is_active`);