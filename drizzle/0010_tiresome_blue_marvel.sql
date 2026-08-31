CREATE TABLE `fms_request_limits` (
	`key_hash` text NOT NULL,
	`window_start` integer NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fms_request_limits_bucket` ON `fms_request_limits` (`key_hash`,`window_start`);--> statement-breakpoint
CREATE INDEX `idx_fms_request_limits_updated` ON `fms_request_limits` (`updated_at`);--> statement-breakpoint
CREATE TABLE `fms_system_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`schema_version` integer NOT NULL,
	`trigger_version` integer DEFAULT 0 NOT NULL,
	`migration_status` text NOT NULL,
	`maintenance_mode` integer DEFAULT false NOT NULL,
	`last_activated_release` text,
	`last_migration_at` text,
	`last_successful_backup_at` text,
	`last_backup_status` text,
	`last_restore_test_at` text,
	`last_restore_test_status` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_fms_login_failures_failed_at` ON `fms_login_failures` (`failed_at`);--> statement-breakpoint
CREATE INDEX `idx_fms_sessions_expires` ON `fms_sessions` (`expires_at`);--> statement-breakpoint
INSERT OR IGNORE INTO `fms_system_state`
	(`id`,`schema_version`,`trigger_version`,`migration_status`,`maintenance_mode`,`last_migration_at`,`updated_at`)
VALUES (1,10,0,'MIGRATING',0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
