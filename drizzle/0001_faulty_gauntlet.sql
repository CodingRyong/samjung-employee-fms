ALTER TABLE `status_history` RENAME COLUMN "created_at" TO "started_at";--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` integer NOT NULL,
	`file_name` text NOT NULL,
	`object_key` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`uploaded_by` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`uploaded_by`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_attachments_entity` ON `attachments` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `customers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`contact_name` text,
	`contact_phone` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `schedules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`schedule_type` text NOT NULL,
	`employee_id` integer,
	`site_id` integer,
	`task_id` integer,
	`start_at` text NOT NULL,
	`end_at` text NOT NULL,
	`status` text DEFAULT '예정' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`site_id`) REFERENCES `work_sites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_schedules_employee_start` ON `schedules` (`employee_id`,`start_at`);--> statement-breakpoint
CREATE INDEX `idx_schedules_site_start` ON `schedules` (`site_id`,`start_at`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`task_type` text NOT NULL,
	`assignee_id` integer,
	`site_id` integer,
	`customer_id` integer,
	`start_date` text NOT NULL,
	`due_date` text NOT NULL,
	`priority` text DEFAULT '보통' NOT NULL,
	`status` text DEFAULT '예정' NOT NULL,
	`progress` integer DEFAULT 0 NOT NULL,
	`instruction` text DEFAULT '' NOT NULL,
	`created_by` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`assignee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`site_id`) REFERENCES `work_sites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_tasks_assignee_status` ON `tasks` (`assignee_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_tasks_due_status` ON `tasks` (`due_date`,`status`);--> statement-breakpoint
CREATE INDEX `idx_tasks_site` ON `tasks` (`site_id`);--> statement-breakpoint
CREATE TABLE `work_sites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`address` text NOT NULL,
	`customer_id` integer,
	`manager_id` integer,
	`work_type` text NOT NULL,
	`visit_start_at` text,
	`visit_end_at` text,
	`status` text DEFAULT '예정' NOT NULL,
	`progress` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`manager_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_work_sites_status_visit` ON `work_sites` (`status`,`visit_start_at`);--> statement-breakpoint
DROP INDEX `idx_status_history_employee_created`;--> statement-breakpoint
ALTER TABLE `status_history` ADD `task_id` integer REFERENCES tasks(id);--> statement-breakpoint
ALTER TABLE `status_history` ADD `site_id` integer REFERENCES work_sites(id);--> statement-breakpoint
ALTER TABLE `status_history` ADD `ended_at` text;--> statement-breakpoint
ALTER TABLE `status_history` ADD `expected_end_at` text;--> statement-breakpoint
CREATE INDEX `idx_status_history_employee_started` ON `status_history` (`employee_id`,`started_at`);--> statement-breakpoint
ALTER TABLE `status_history` DROP COLUMN `project_start`;--> statement-breakpoint
ALTER TABLE `status_history` DROP COLUMN `project_end`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_leave_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`leave_type` text NOT NULL,
	`start_at` text NOT NULL,
	`end_at` text NOT NULL,
	`minutes` integer NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`approval_status` text DEFAULT '대기' NOT NULL,
	`manager_comment` text DEFAULT '' NOT NULL,
	`reviewed_by` integer,
	`reviewed_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reviewed_by`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_leave_requests`("id", "employee_id", "leave_type", "start_at", "end_at", "minutes", "reason", "approval_status", "manager_comment", "reviewed_by", "reviewed_at", "created_at")
SELECT "id", "employee_id", '연차', "leave_date" || 'T09:00:00+09:00', "leave_date" || 'T18:00:00+09:00', "units" * 240, "reason", CASE WHEN "approval_status" = 'approved' THEN '승인' ELSE "approval_status" END, '', NULL, NULL, "created_at" FROM `leave_requests`;--> statement-breakpoint
DROP TABLE `leave_requests`;--> statement-breakpoint
ALTER TABLE `__new_leave_requests` RENAME TO `leave_requests`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_leave_requests_employee_start` ON `leave_requests` (`employee_id`,`start_at`);--> statement-breakpoint
CREATE INDEX `idx_leave_requests_approval` ON `leave_requests` (`approval_status`,`start_at`);--> statement-breakpoint
CREATE TABLE `__new_employees` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`auth_user_id` text,
	`email` text,
	`name` text NOT NULL,
	`department` text DEFAULT '미지정' NOT NULL,
	`grade` text DEFAULT '사원' NOT NULL,
	`role` text NOT NULL,
	`access_role` text DEFAULT 'EMPLOYEE' NOT NULL,
	`company_id` integer NOT NULL,
	`status` text DEFAULT '대기중' NOT NULL,
	`status_detail` text DEFAULT '' NOT NULL,
	`current_task_id` integer,
	`current_site_id` integer,
	`expected_end_at` text,
	`annual_leave_minutes` integer DEFAULT 7200 NOT NULL,
	`used_leave_minutes` integer DEFAULT 0 NOT NULL,
	`scheduled_leave_minutes` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	`joined_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_employees`("id", "auth_user_id", "email", "name", "department", "grade", "role", "access_role", "company_id", "status", "status_detail", "current_task_id", "current_site_id", "expected_end_at", "annual_leave_minutes", "used_leave_minutes", "scheduled_leave_minutes", "updated_at", "joined_at")
SELECT "id", "auth_user_id", "email", "name", '미지정', '사원', "role",
  CASE LOWER("access_role") WHEN 'admin' THEN 'ADMIN' WHEN 'manager' THEN 'MANAGER' ELSE 'EMPLOYEE' END,
  "company_id",
  CASE "status" WHEN '근무 중' THEN '근무중' WHEN '업무 수행 중' THEN '업무수행중' WHEN '현장 업무' THEN '현장업무' WHEN '휴가 중' THEN '휴가/휴무' ELSE "status" END,
  "status_detail", NULL, NULL, "project_end", "annual_leave_units" * 240, "used_leave_units" * 240, "scheduled_leave_units" * 240, "updated_at", "joined_at" FROM `employees`;--> statement-breakpoint
DROP TABLE `employees`;--> statement-breakpoint
ALTER TABLE `__new_employees` RENAME TO `employees`;--> statement-breakpoint
CREATE UNIQUE INDEX `employees_auth_user_id_unique` ON `employees` (`auth_user_id`);--> statement-breakpoint
CREATE INDEX `idx_employees_company_status` ON `employees` (`company_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_employees_auth_user_id` ON `employees` (`auth_user_id`);--> statement-breakpoint
CREATE INDEX `idx_employees_department` ON `employees` (`department`);--> statement-breakpoint
ALTER TABLE `attendance_records` ADD `site_work_minutes` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `attendance_records` ADD `outside_work_minutes` integer DEFAULT 0 NOT NULL;
