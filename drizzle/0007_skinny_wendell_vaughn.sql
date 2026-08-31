ALTER TABLE `employee_status_events` ADD `basis_event_id` integer REFERENCES employee_status_events(id);--> statement-breakpoint
CREATE INDEX `idx_employee_status_events_org_date_employee` ON `employee_status_events` (`organization_id`,`status_date`,`employee_id`,`occurred_at`);
