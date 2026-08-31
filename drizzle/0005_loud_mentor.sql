CREATE TABLE `employee_leaves` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`employee_id` integer NOT NULL,
	`leave_date` text NOT NULL,
	`leave_type` text DEFAULT 'FULL_DAY' NOT NULL CHECK (`leave_type` IN ('FULL_DAY','AM_HALF','PM_HALF')),
	`source` text NOT NULL CHECK (`source` IN ('EMPLOYEE','ADMIN','MIGRATION')),
	`created_by_user_id` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_by_user_id` integer,
	`updated_at` text NOT NULL,
	`memo` text DEFAULT '' NOT NULL,
	`cancelled_by_user_id` integer,
	`cancelled_at` text,
	`cancellation_reason` text,
	`request_key` text NOT NULL,
	`legacy_history_id` integer,
	`legacy_status_id` integer,
	FOREIGN KEY (`company_id`) REFERENCES `fms_companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by_user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cancelled_by_user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_employee_leaves_company_date` ON `employee_leaves` (`company_id`,`leave_date`);--> statement-breakpoint
CREATE INDEX `idx_employee_leaves_employee_date` ON `employee_leaves` (`employee_id`,`leave_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_leaves_active_day` ON `employee_leaves` (`employee_id`,`leave_date`) WHERE "employee_leaves"."cancelled_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_leaves_request_key` ON `employee_leaves` (`request_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_leaves_legacy_history` ON `employee_leaves` (`legacy_history_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_leaves_legacy_status` ON `employee_leaves` (`legacy_status_id`);--> statement-breakpoint
CREATE TABLE `employee_status_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`employee_id` integer NOT NULL,
	`event_type` text NOT NULL CHECK (`event_type` IN ('CLOCK_IN','OUTSIDE_START','OUTSIDE_END','CLOCK_OUT','STATUS_RESET')),
	`status_date` text NOT NULL,
	`occurred_at` text NOT NULL,
	`created_at` text NOT NULL,
	`performed_by_user_id` integer NOT NULL,
	`source` text NOT NULL CHECK (`source` IN ('EMPLOYEE','ADMIN','MIGRATION')),
	`note` text DEFAULT '' NOT NULL,
	`site_name` text,
	`expected_end_time` text,
	`correction_of_event_id` integer,
	`request_key` text NOT NULL,
	`legacy_history_id` integer,
	`legacy_status_id` integer,
	FOREIGN KEY (`company_id`) REFERENCES `fms_companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`performed_by_user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`correction_of_event_id`) REFERENCES `employee_status_events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_employee_status_events_employee_date` ON `employee_status_events` (`employee_id`,`status_date`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `idx_employee_status_events_company_date` ON `employee_status_events` (`company_id`,`status_date`,`event_type`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_status_events_request_key` ON `employee_status_events` (`request_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_status_events_legacy_history` ON `employee_status_events` (`legacy_history_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_status_events_legacy_status` ON `employee_status_events` (`legacy_status_id`);--> statement-breakpoint
CREATE TABLE `fms_audit_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer,
	`actor_user_id` integer NOT NULL,
	`target_type` text NOT NULL,
	`target_id` integer NOT NULL,
	`action` text NOT NULL,
	`request_key` text NOT NULL,
	`before_json` text NOT NULL,
	`after_json` text NOT NULL,
	`reason` text NOT NULL CHECK (length(trim(`reason`)) BETWEEN 2 AND 300),
	`created_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `fms_companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_fms_audit_logs_actor_created` ON `fms_audit_logs` (`actor_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_fms_audit_logs_target_created` ON `fms_audit_logs` (`target_type`,`target_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_fms_audit_logs_action_created` ON `fms_audit_logs` (`action`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fms_audit_logs_request_key` ON `fms_audit_logs` (`request_key`);--> statement-breakpoint
CREATE TABLE `fms_owner_company_access` (
	`owner_user_id` integer NOT NULL,
	`company_id` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `fms_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`) REFERENCES `fms_companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fms_owner_company_access_unique` ON `fms_owner_company_access` (`owner_user_id`,`company_id`);--> statement-breakpoint
CREATE INDEX `idx_fms_owner_company_access_company` ON `fms_owner_company_access` (`company_id`,`owner_user_id`);--> statement-breakpoint
ALTER TABLE `fms_companies` ADD `timezone` text DEFAULT 'Asia/Seoul' NOT NULL;--> statement-breakpoint
INSERT OR IGNORE INTO `fms_owner_company_access` (`owner_user_id`,`company_id`,`created_at`)
SELECT u.id, c.id, datetime('now') FROM `fms_users` u CROSS JOIN `fms_companies` c
WHERE u.role = 'OWNER' AND u.login_id = 'owner' AND u.deleted_at IS NULL;--> statement-breakpoint
INSERT OR IGNORE INTO `employee_status_events`
  (`company_id`,`employee_id`,`event_type`,`status_date`,`occurred_at`,`created_at`,
   `performed_by_user_id`,`source`,`note`,`site_name`,`expected_end_time`,`request_key`,`legacy_history_id`)
WITH ordered AS (
  SELECT h.*, LAG(h.status) OVER (
    PARTITION BY h.user_id, h.status_date ORDER BY h.created_at, h.id
  ) AS previous_status
  FROM `daily_status_history` h
)
SELECT u.company_id, h.user_id,
  CASE
    WHEN h.status = 'OUTSIDE' THEN 'OUTSIDE_START'
    WHEN h.status IN ('OFF_WORK','OFFWORK') THEN 'CLOCK_OUT'
    WHEN h.status = 'UNREGISTERED' THEN 'STATUS_RESET'
    WHEN h.status IN ('WORK','WORKING') AND h.previous_status = 'OUTSIDE' THEN 'OUTSIDE_END'
    ELSE 'CLOCK_IN'
  END,
  h.status_date, h.created_at, h.created_at, h.changed_by_user_id, 'MIGRATION',
  '기존 상태 변경 기록 이관', h.site_name, h.expected_end_time,
  'legacy_history_' || h.id, h.id
FROM ordered h JOIN `fms_users` u ON u.id = h.user_id
WHERE h.status IN ('WORK','WORKING','OUTSIDE','OFF_WORK','OFFWORK','UNREGISTERED')
  AND (
    h.previous_status IS NULL
    OR (h.status = 'OUTSIDE' AND h.previous_status != 'OUTSIDE')
    OR (h.status IN ('WORK','WORKING') AND h.previous_status NOT IN ('WORK','WORKING'))
    OR (h.status IN ('OFF_WORK','OFFWORK') AND h.previous_status NOT IN ('OFF_WORK','OFFWORK'))
    OR (h.status = 'UNREGISTERED' AND h.previous_status != 'UNREGISTERED')
  );--> statement-breakpoint
INSERT OR IGNORE INTO `employee_status_events`
  (`company_id`,`employee_id`,`event_type`,`status_date`,`occurred_at`,`created_at`,
   `performed_by_user_id`,`source`,`note`,`site_name`,`expected_end_time`,`request_key`,`legacy_status_id`)
SELECT u.company_id, d.user_id,
  CASE d.status WHEN 'OUTSIDE' THEN 'OUTSIDE_START' WHEN 'OFF_WORK' THEN 'CLOCK_OUT'
    WHEN 'OFFWORK' THEN 'CLOCK_OUT' ELSE 'CLOCK_IN' END,
  d.status_date, d.updated_at, d.updated_at, d.user_id, 'MIGRATION',
  '기존 일일 상태 이관', d.site_name, d.expected_end_time,
  'legacy_status_' || d.id, d.id
FROM `daily_statuses` d JOIN `fms_users` u ON u.id = d.user_id
WHERE d.status IN ('WORK','WORKING','OUTSIDE','OFF_WORK','OFFWORK')
  AND NOT EXISTS (
    SELECT 1 FROM `employee_status_events` e
    WHERE e.employee_id = d.user_id AND e.status_date = d.status_date
  );--> statement-breakpoint
INSERT OR IGNORE INTO `employee_leaves`
  (`company_id`,`employee_id`,`leave_date`,`leave_type`,`source`,`created_by_user_id`,
   `created_at`,`updated_by_user_id`,`updated_at`,`memo`,`cancelled_by_user_id`,`cancelled_at`,
   `cancellation_reason`,`request_key`,`legacy_history_id`)
WITH first_leave AS (
  SELECT h.*, ROW_NUMBER() OVER (
    PARTITION BY h.user_id, h.status_date ORDER BY h.created_at, h.id
  ) AS leave_rank
  FROM `daily_status_history` h WHERE h.status = 'LEAVE'
), latest_history AS (
  SELECT h.*, ROW_NUMBER() OVER (
    PARTITION BY h.user_id, h.status_date ORDER BY h.created_at DESC, h.id DESC
  ) AS history_rank
  FROM `daily_status_history` h
)
SELECT u.company_id, first.user_id, first.status_date, 'FULL_DAY', 'MIGRATION',
  first.changed_by_user_id, first.created_at,
  CASE WHEN current.id IS NOT NULL THEN current.user_id ELSE latest.changed_by_user_id END,
  COALESCE(current.updated_at, latest.created_at, first.created_at), '기존 휴가 상태 이관',
  CASE WHEN COALESCE(current.status, latest.status) = 'LEAVE' THEN NULL
    WHEN current.id IS NOT NULL THEN current.user_id ELSE latest.changed_by_user_id END,
  CASE WHEN COALESCE(current.status, latest.status) = 'LEAVE' THEN NULL
    ELSE COALESCE(current.updated_at, latest.created_at, first.created_at) END,
  CASE WHEN COALESCE(current.status, latest.status) = 'LEAVE' THEN NULL
    ELSE '기존 기록에서 이후 비휴가 상태 확인' END,
  'legacy_leave_history_' || first.id, first.id
FROM first_leave first
JOIN `fms_users` u ON u.id = first.user_id
LEFT JOIN `daily_statuses` current ON current.user_id = first.user_id
  AND current.status_date = first.status_date
LEFT JOIN latest_history latest ON latest.user_id = first.user_id
  AND latest.status_date = first.status_date AND latest.history_rank = 1
WHERE first.leave_rank = 1;--> statement-breakpoint
INSERT OR IGNORE INTO `employee_leaves`
  (`company_id`,`employee_id`,`leave_date`,`leave_type`,`source`,`created_by_user_id`,
   `created_at`,`updated_by_user_id`,`updated_at`,`memo`,`request_key`,`legacy_status_id`)
SELECT u.company_id, d.user_id, d.status_date, 'FULL_DAY', 'MIGRATION', d.user_id,
  d.updated_at, d.user_id, d.updated_at, '기존 휴가 상태 이관',
  'legacy_leave_status_' || d.id, d.id
FROM `daily_statuses` d JOIN `fms_users` u ON u.id = d.user_id
WHERE d.status = 'LEAVE' AND NOT EXISTS (
  SELECT 1 FROM `employee_leaves` l
  WHERE l.employee_id = d.user_id AND l.leave_date = d.status_date AND l.cancelled_at IS NULL
);--> statement-breakpoint
UPDATE `daily_statuses` SET `status` = 'WORKING' WHERE `status` = 'WORK';--> statement-breakpoint
CREATE TRIGGER `employee_status_events_validate_target`
BEFORE INSERT ON `employee_status_events`
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM `fms_users` u WHERE u.id = NEW.employee_id
      AND u.company_id = NEW.company_id AND u.role = 'EMPLOYEE'
  ) THEN RAISE(ABORT, 'STATUS_EVENT_TARGET_MISMATCH') END;
END;--> statement-breakpoint
CREATE TRIGGER `employee_status_events_validate_employee`
BEFORE INSERT ON `employee_status_events` WHEN NEW.source = 'EMPLOYEE'
BEGIN
  SELECT CASE WHEN NEW.performed_by_user_id != NEW.employee_id
    OR NEW.event_type NOT IN ('CLOCK_IN','OUTSIDE_START','OUTSIDE_END','CLOCK_OUT')
    THEN RAISE(ABORT, 'EMPLOYEE_EVENT_IDENTITY_MISMATCH') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM `employee_leaves` l WHERE l.employee_id = NEW.employee_id
      AND l.leave_date = NEW.status_date AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
  ) THEN RAISE(ABORT, 'EMPLOYEE_ON_LEAVE') END;
  SELECT CASE
    WHEN NEW.event_type = 'CLOCK_IN' AND COALESCE((
      SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
        WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
      FROM `employee_status_events` WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
      ORDER BY occurred_at DESC, id DESC LIMIT 1
    ), 'UNREGISTERED') != 'UNREGISTERED' THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
    WHEN NEW.event_type = 'OUTSIDE_START' AND COALESCE((
      SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
        WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
      FROM `employee_status_events` WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
      ORDER BY occurred_at DESC, id DESC LIMIT 1
    ), 'UNREGISTERED') != 'WORKING' THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
    WHEN NEW.event_type = 'OUTSIDE_END' AND COALESCE((
      SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
        WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
      FROM `employee_status_events` WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
      ORDER BY occurred_at DESC, id DESC LIMIT 1
    ), 'UNREGISTERED') != 'OUTSIDE' THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
    WHEN NEW.event_type = 'CLOCK_OUT' AND COALESCE((
      SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
        WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
      FROM `employee_status_events` WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
      ORDER BY occurred_at DESC, id DESC LIMIT 1
    ), 'UNREGISTERED') NOT IN ('WORKING','OUTSIDE') THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
  END;
END;--> statement-breakpoint
CREATE TRIGGER `employee_status_events_validate_admin_basis`
BEFORE INSERT ON `employee_status_events` WHEN NEW.source = 'ADMIN'
BEGIN
  SELECT CASE WHEN NEW.correction_of_event_id IS NOT (
    SELECT e.id FROM `employee_status_events` e
    WHERE e.employee_id = NEW.employee_id AND e.status_date = NEW.status_date
    ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1
  ) THEN RAISE(ABORT, 'STALE_ADMIN_CORRECTION') END;
END;--> statement-breakpoint
CREATE TRIGGER `employee_leaves_validate_employee`
BEFORE INSERT ON `employee_leaves` WHEN NEW.source = 'EMPLOYEE'
BEGIN
  SELECT CASE WHEN NEW.created_by_user_id != NEW.employee_id
    THEN RAISE(ABORT, 'EMPLOYEE_LEAVE_IDENTITY_MISMATCH') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM `employee_status_events` e
    WHERE e.employee_id = NEW.employee_id AND e.status_date = NEW.leave_date
  ) THEN RAISE(ABORT, 'LEAVE_AFTER_STATUS_EVENT') END;
END;--> statement-breakpoint
CREATE TRIGGER `employee_leaves_validate_target`
BEFORE INSERT ON `employee_leaves`
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM `fms_users` u WHERE u.id = NEW.employee_id
      AND u.company_id = NEW.company_id AND u.role = 'EMPLOYEE'
  ) THEN RAISE(ABORT, 'LEAVE_TARGET_MISMATCH') END;
END;--> statement-breakpoint
CREATE TRIGGER `employee_leaves_protect_identity`
BEFORE UPDATE ON `employee_leaves` WHEN
  NEW.company_id IS NOT OLD.company_id OR NEW.employee_id IS NOT OLD.employee_id
  OR NEW.leave_date IS NOT OLD.leave_date OR NEW.leave_type IS NOT OLD.leave_type
  OR NEW.source IS NOT OLD.source OR NEW.created_by_user_id IS NOT OLD.created_by_user_id
  OR NEW.created_at IS NOT OLD.created_at OR NEW.request_key IS NOT OLD.request_key
  OR NEW.legacy_history_id IS NOT OLD.legacy_history_id OR NEW.legacy_status_id IS NOT OLD.legacy_status_id
  OR (NEW.cancelled_at IS NOT NULL AND NEW.cancelled_by_user_id IS NULL)
BEGIN SELECT RAISE(ABORT, 'LEAVE_IDENTITY_IMMUTABLE'); END;--> statement-breakpoint
CREATE TRIGGER `employee_leaves_cancel_immutable`
BEFORE UPDATE ON `employee_leaves` WHEN OLD.cancelled_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'LEAVE_CANCEL_IMMUTABLE'); END;--> statement-breakpoint
CREATE TRIGGER `employee_leaves_no_delete`
BEFORE DELETE ON `employee_leaves`
BEGIN SELECT RAISE(ABORT, 'LEAVE_DELETE_FORBIDDEN'); END;--> statement-breakpoint
CREATE TRIGGER `fms_audit_logs_validate_leave_basis`
BEFORE INSERT ON `fms_audit_logs`
WHEN NEW.action IN ('LEAVE_REGISTER','LEAVE_UPDATE','LEAVE_CANCEL')
BEGIN
  SELECT CASE WHEN COALESCE(CAST(json_extract(NEW.before_json, '$.eventId') AS INTEGER), -1)
    != COALESCE((
      SELECT e.id FROM `employee_status_events` e
      WHERE e.employee_id = NEW.target_id
        AND e.status_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
      ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1
    ), -1)
    THEN RAISE(ABORT, 'STALE_LEAVE_CORRECTION') END;
  SELECT CASE WHEN
    COALESCE(CAST(json_extract(NEW.before_json, '$.leaveId') AS INTEGER), -1)
      != COALESCE((
        SELECT l.id FROM `employee_leaves` l
        WHERE l.employee_id = NEW.target_id
          AND l.leave_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
          AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
        ORDER BY l.id DESC LIMIT 1
      ), -1)
    OR COALESCE(CAST(json_extract(NEW.before_json, '$.leaveUpdatedAt') AS TEXT), '')
      != COALESCE((
        SELECT l.updated_at FROM `employee_leaves` l
        WHERE l.employee_id = NEW.target_id
          AND l.leave_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
          AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
        ORDER BY l.id DESC LIMIT 1
      ), '')
    THEN RAISE(ABORT, 'STALE_LEAVE_CORRECTION') END;
END;--> statement-breakpoint
CREATE TRIGGER `employee_status_events_no_update`
BEFORE UPDATE ON `employee_status_events`
BEGIN SELECT RAISE(ABORT, 'STATUS_EVENTS_IMMUTABLE'); END;--> statement-breakpoint
CREATE TRIGGER `employee_status_events_no_delete`
BEFORE DELETE ON `employee_status_events`
BEGIN SELECT RAISE(ABORT, 'STATUS_EVENTS_IMMUTABLE'); END;--> statement-breakpoint
CREATE TRIGGER `fms_audit_logs_no_update`
BEFORE UPDATE ON `fms_audit_logs`
BEGIN SELECT RAISE(ABORT, 'AUDIT_LOGS_IMMUTABLE'); END;--> statement-breakpoint
CREATE TRIGGER `fms_audit_logs_no_delete`
BEFORE DELETE ON `fms_audit_logs`
BEGIN SELECT RAISE(ABORT, 'AUDIT_LOGS_IMMUTABLE'); END;--> statement-breakpoint
INSERT OR IGNORE INTO `fms_audit_logs`
  (`company_id`,`actor_user_id`,`target_type`,`target_id`,`action`,`request_key`,
   `before_json`,`after_json`,`reason`,`created_at`)
SELECT NULL, u.id, 'SYSTEM_MIGRATION', 0, 'CORE_OPERATION_PHASE1_BACKFILL',
  'system_core_operation_phase1_backfill', 'null',
  '{"migration":"core_operation_phase1","status":"complete"}',
  'Core Operation Phase 1 기존 기록 이관 완료',
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM `fms_users` u WHERE u.role = 'OWNER' AND u.login_id = 'owner' LIMIT 1;
