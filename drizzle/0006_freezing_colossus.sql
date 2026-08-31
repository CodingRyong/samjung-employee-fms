CREATE TABLE `fms_organizations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL UNIQUE,
	`status` text DEFAULT 'ACTIVE' NOT NULL CHECK (`status` IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
	`timezone` text DEFAULT 'Asia/Seoul' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_fms_organizations_status_name` ON `fms_organizations` (`status`,`name`);
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_organizations`
  (`id`, `name`, `slug`, `status`, `timezone`, `created_at`, `updated_at`)
VALUES
  (1, '삼정', 'samjung', 'ACTIVE', 'Asia/Seoul',
   strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
CREATE TABLE `fms_tenant_migration_issues` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_name` text NOT NULL,
	`record_id` integer NOT NULL,
	`issue` text NOT NULL,
	`detected_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fms_tenant_migration_issue_record`
  ON `fms_tenant_migration_issues` (`table_name`,`record_id`,`issue`);
--> statement-breakpoint
-- Existing FMS rows are all Samjung data. A constant default keeps this migration additive on
-- populated SQLite/D1 tables; runtime tenant-integrity triggers enforce all subsequent writes.
ALTER TABLE `fms_companies` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `fms_companies` ADD `status` text NOT NULL DEFAULT 'ACTIVE'
  CHECK (`status` IN ('ACTIVE', 'INACTIVE'));
--> statement-breakpoint
ALTER TABLE `fms_companies` ADD `updated_at` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `fms_users` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `fms_owner_company_access` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `daily_statuses` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `daily_status_history` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `employee_status_events` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `employee_leaves` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `fms_audit_logs` ADD `organization_id` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
UPDATE `fms_companies` SET `updated_at` = `created_at` WHERE `updated_at` = '';
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`, `record_id`, `issue`, `detected_at`)
SELECT 'fms_users', `id`, 'PLATFORM_ADMIN_SELECTION_REQUIRED',
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM `fms_users`
WHERE `role` = 'OWNER'
  AND (SELECT COUNT(*) FROM `fms_users` WHERE `role` = 'OWNER') > 1;
--> statement-breakpoint
UPDATE `fms_users` SET `role` = 'PLATFORM_ADMIN'
WHERE `role` = 'OWNER'
  AND (SELECT COUNT(*) FROM `fms_users` WHERE `role` = 'OWNER') = 1;
--> statement-breakpoint
UPDATE `fms_users` SET `role` = 'ORG_ADMIN' WHERE `role` = 'OWNER';
--> statement-breakpoint
CREATE INDEX `idx_fms_companies_org_status`
  ON `fms_companies` (`organization_id`,`status`,`name`);
--> statement-breakpoint
CREATE INDEX `idx_fms_users_org_company_active`
  ON `fms_users` (`organization_id`,`company_id`,`is_active`);
--> statement-breakpoint
CREATE INDEX `idx_fms_users_org_role_active`
  ON `fms_users` (`organization_id`,`role`,`is_active`);
--> statement-breakpoint
CREATE INDEX `idx_daily_statuses_org_date_status`
  ON `daily_statuses` (`organization_id`,`status_date`,`status`);
--> statement-breakpoint
CREATE INDEX `idx_daily_status_history_org_created`
  ON `daily_status_history` (`organization_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_employee_status_events_org_employee_date`
  ON `employee_status_events` (`organization_id`,`employee_id`,`status_date`,`occurred_at`);
--> statement-breakpoint
CREATE INDEX `idx_employee_status_events_org_company_date`
  ON `employee_status_events` (`organization_id`,`company_id`,`status_date`,`event_type`);
--> statement-breakpoint
CREATE INDEX `idx_employee_leaves_org_employee_date`
  ON `employee_leaves` (`organization_id`,`employee_id`,`leave_date`);
--> statement-breakpoint
CREATE INDEX `idx_employee_leaves_org_company_date`
  ON `employee_leaves` (`organization_id`,`company_id`,`leave_date`);
--> statement-breakpoint
CREATE INDEX `idx_fms_audit_logs_org_created`
  ON `fms_audit_logs` (`organization_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_fms_audit_logs_org_target_created`
  ON `fms_audit_logs` (`organization_id`,`target_type`,`target_id`,`created_at`);
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`,`record_id`,`issue`,`detected_at`)
SELECT 'fms_users', u.id, 'COMPANY_ORGANIZATION_MISMATCH', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM fms_users u LEFT JOIN fms_companies c ON c.id = u.company_id
WHERE c.id IS NULL OR c.organization_id != u.organization_id;
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`,`record_id`,`issue`,`detected_at`)
SELECT 'fms_owner_company_access', a.rowid, 'ADMIN_COMPANY_ORGANIZATION_MISMATCH', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM fms_owner_company_access a
LEFT JOIN fms_users u ON u.id = a.owner_user_id
LEFT JOIN fms_companies c ON c.id = a.company_id
WHERE u.id IS NULL OR c.id IS NULL OR u.organization_id != a.organization_id
   OR c.organization_id != a.organization_id;
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`,`record_id`,`issue`,`detected_at`)
SELECT 'daily_statuses', d.id, 'DAILY_STATUS_TENANT_LINK_MISMATCH', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM daily_statuses d LEFT JOIN fms_users u ON u.id = d.user_id
WHERE u.id IS NULL OR u.organization_id != d.organization_id;
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`,`record_id`,`issue`,`detected_at`)
SELECT 'daily_status_history', h.id, 'STATUS_HISTORY_TENANT_LINK_MISMATCH', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM daily_status_history h
LEFT JOIN fms_users target ON target.id = h.user_id
LEFT JOIN fms_users actor ON actor.id = h.changed_by_user_id
WHERE target.id IS NULL OR actor.id IS NULL OR target.organization_id != h.organization_id
   OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != h.organization_id);
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`,`record_id`,`issue`,`detected_at`)
SELECT 'employee_status_events', e.id, 'EVENT_TENANT_LINK_MISMATCH', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM employee_status_events e
LEFT JOIN fms_users employee ON employee.id = e.employee_id
LEFT JOIN fms_users actor ON actor.id = e.performed_by_user_id
LEFT JOIN fms_companies c ON c.id = e.company_id
WHERE employee.id IS NULL OR actor.id IS NULL OR c.id IS NULL
   OR employee.organization_id != e.organization_id OR c.organization_id != e.organization_id
   OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != e.organization_id);
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`,`record_id`,`issue`,`detected_at`)
SELECT 'employee_leaves', l.id, 'LEAVE_TENANT_LINK_MISMATCH', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM employee_leaves l
LEFT JOIN fms_users employee ON employee.id = l.employee_id
LEFT JOIN fms_users actor ON actor.id = l.created_by_user_id
LEFT JOIN fms_companies c ON c.id = l.company_id
WHERE employee.id IS NULL OR actor.id IS NULL OR c.id IS NULL
   OR employee.organization_id != l.organization_id OR c.organization_id != l.organization_id
   OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != l.organization_id);
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_tenant_migration_issues`
  (`table_name`,`record_id`,`issue`,`detected_at`)
SELECT 'fms_audit_logs', a.id, 'AUDIT_TENANT_LINK_MISMATCH', strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM fms_audit_logs a
LEFT JOIN fms_users actor ON actor.id = a.actor_user_id
LEFT JOIN fms_companies c ON c.id = a.company_id
WHERE actor.id IS NULL OR (a.company_id IS NOT NULL AND c.id IS NULL)
   OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != a.organization_id)
   OR (c.id IS NOT NULL AND c.organization_id != a.organization_id);
--> statement-breakpoint
INSERT OR IGNORE INTO `fms_audit_logs`
  (`organization_id`,`company_id`,`actor_user_id`,`target_type`,`target_id`,`action`,`request_key`,
   `before_json`,`after_json`,`reason`,`created_at`)
SELECT 1, NULL, u.id, 'ORGANIZATION', 1, 'COMMERCIAL_PHASE2_MIGRATION',
  'system_commercial_phase2_migration', '{}',
  '{"organization":"삼정","status":"ACTIVE"}', '상용 Phase 2 조직 이관',
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM fms_users u WHERE u.role = 'PLATFORM_ADMIN' ORDER BY u.id LIMIT 1;
--> statement-breakpoint
PRAGMA optimize;
