CREATE TABLE `attendance_records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`work_date` text NOT NULL,
	`clock_in_at` text NOT NULL,
	`clock_out_at` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_attendance_work_date` ON `attendance_records` (`work_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_attendance_employee_date` ON `attendance_records` (`employee_id`,`work_date`);--> statement-breakpoint
CREATE TABLE `companies` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_name_unique` ON `companies` (`name`);--> statement-breakpoint
CREATE TABLE `employees` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`auth_user_id` text,
	`email` text,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`company_id` integer NOT NULL,
	`status` text DEFAULT '근무 중' NOT NULL,
	`access_role` text DEFAULT 'employee' NOT NULL,
	`status_detail` text DEFAULT '' NOT NULL,
	`project_start` text,
	`project_end` text,
	`annual_leave_units` integer DEFAULT 30 NOT NULL,
	`used_leave_units` integer DEFAULT 0 NOT NULL,
	`scheduled_leave_units` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	`joined_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employees_auth_user_id_unique` ON `employees` (`auth_user_id`);--> statement-breakpoint
CREATE INDEX `idx_employees_company_status` ON `employees` (`company_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_employees_auth_user_id` ON `employees` (`auth_user_id`);--> statement-breakpoint
CREATE TABLE `leave_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`leave_date` text NOT NULL,
	`units` integer NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`approval_status` text DEFAULT 'approved' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_leave_requests_employee_date` ON `leave_requests` (`employee_id`,`leave_date`);--> statement-breakpoint
CREATE TABLE `status_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`status` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`project_start` text,
	`project_end` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_status_history_employee_created` ON `status_history` (`employee_id`,`created_at`);