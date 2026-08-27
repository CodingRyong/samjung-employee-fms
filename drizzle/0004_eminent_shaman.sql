CREATE TABLE `fms_login_failures` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key_hash` text NOT NULL,
	`failed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_fms_login_failures_key_time` ON `fms_login_failures` (`key_hash`,`failed_at`);--> statement-breakpoint
ALTER TABLE `fms_users` ADD `must_change_password` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `fms_users` SET `must_change_password` = true WHERE `role` = 'EMPLOYEE' AND `deleted_at` IS NULL;
