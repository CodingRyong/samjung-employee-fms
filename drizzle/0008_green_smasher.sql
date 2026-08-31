ALTER TABLE `employee_status_events` ADD `admin_operation` text;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employee_status_events_time_correction_unique` ON `employee_status_events` (`correction_of_event_id`) WHERE "employee_status_events"."admin_operation" = 'TIME_CORRECTION';
