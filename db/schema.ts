import { sql } from 'drizzle-orm';
import { type AnySQLiteColumn, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const companies = sqliteTable('companies', {
  id: integer('id').primaryKey(),
  name: text('name').notNull().unique(),
});

export const employees = sqliteTable('employees', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  authUserId: text('auth_user_id').unique(),
  email: text('email'),
  name: text('name').notNull(),
  department: text('department').notNull().default('미지정'),
  grade: text('grade').notNull().default('사원'),
  role: text('role').notNull(),
  accessRole: text('access_role', { enum: ['EMPLOYEE', 'MANAGER', 'ADMIN'] }).notNull().default('EMPLOYEE'),
  companyId: integer('company_id').notNull().references(() => companies.id),
  status: text('status').notNull().default('대기중'),
  statusDetail: text('status_detail').notNull().default(''),
  currentTaskId: integer('current_task_id'),
  currentSiteId: integer('current_site_id'),
  expectedEndAt: text('expected_end_at'),
  annualLeaveMinutes: integer('annual_leave_minutes').notNull().default(7200),
  usedLeaveMinutes: integer('used_leave_minutes').notNull().default(0),
  scheduledLeaveMinutes: integer('scheduled_leave_minutes').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
  joinedAt: text('joined_at').notNull(),
}, (table) => [
  index('idx_employees_company_status').on(table.companyId, table.status),
  index('idx_employees_auth_user_id').on(table.authUserId),
  index('idx_employees_department').on(table.department),
]);

export const customers = sqliteTable('customers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  contactName: text('contact_name'),
  contactPhone: text('contact_phone'),
  createdAt: text('created_at').notNull(),
});

export const workSites = sqliteTable('work_sites', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  address: text('address').notNull(),
  customerId: integer('customer_id').references(() => customers.id),
  managerId: integer('manager_id').references(() => employees.id),
  workType: text('work_type').notNull(),
  visitStartAt: text('visit_start_at'),
  visitEndAt: text('visit_end_at'),
  status: text('status').notNull().default('예정'),
  progress: integer('progress').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [index('idx_work_sites_status_visit').on(table.status, table.visitStartAt)]);

export const tasks = sqliteTable('tasks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  taskType: text('task_type').notNull(),
  assigneeId: integer('assignee_id').references(() => employees.id),
  siteId: integer('site_id').references(() => workSites.id),
  customerId: integer('customer_id').references(() => customers.id),
  startDate: text('start_date').notNull(),
  dueDate: text('due_date').notNull(),
  priority: text('priority').notNull().default('보통'),
  status: text('status', { enum: ['예정', '진행중', '검토중', '완료'] }).notNull().default('예정'),
  progress: integer('progress').notNull().default(0),
  instruction: text('instruction').notNull().default(''),
  createdBy: integer('created_by').references(() => employees.id),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  index('idx_tasks_assignee_status').on(table.assigneeId, table.status),
  index('idx_tasks_due_status').on(table.dueDate, table.status),
  index('idx_tasks_site').on(table.siteId),
]);

export const schedules = sqliteTable('schedules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  scheduleType: text('schedule_type').notNull(),
  employeeId: integer('employee_id').references(() => employees.id),
  siteId: integer('site_id').references(() => workSites.id),
  taskId: integer('task_id').references(() => tasks.id),
  startAt: text('start_at').notNull(),
  endAt: text('end_at').notNull(),
  status: text('status').notNull().default('예정'),
  createdAt: text('created_at').notNull(),
}, (table) => [
  index('idx_schedules_employee_start').on(table.employeeId, table.startAt),
  index('idx_schedules_site_start').on(table.siteId, table.startAt),
]);

export const attendanceRecords = sqliteTable('attendance_records', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  workDate: text('work_date').notNull(),
  clockInAt: text('clock_in_at').notNull(),
  clockOutAt: text('clock_out_at'),
  siteWorkMinutes: integer('site_work_minutes').notNull().default(0),
  outsideWorkMinutes: integer('outside_work_minutes').notNull().default(0),
}, (table) => [
  index('idx_attendance_work_date').on(table.workDate),
  uniqueIndex('idx_attendance_employee_date').on(table.employeeId, table.workDate),
]);

export const leaveRequests = sqliteTable('leave_requests', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  leaveType: text('leave_type').notNull(),
  startAt: text('start_at').notNull(),
  endAt: text('end_at').notNull(),
  minutes: integer('minutes').notNull(),
  reason: text('reason').notNull().default(''),
  approvalStatus: text('approval_status').notNull().default('대기'),
  managerComment: text('manager_comment').notNull().default(''),
  reviewedBy: integer('reviewed_by').references(() => employees.id),
  reviewedAt: text('reviewed_at'),
  createdAt: text('created_at').notNull(),
}, (table) => [
  index('idx_leave_requests_employee_start').on(table.employeeId, table.startAt),
  index('idx_leave_requests_approval').on(table.approvalStatus, table.startAt),
]);

export const statusHistory = sqliteTable('status_history', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  status: text('status').notNull(),
  detail: text('detail').notNull().default(''),
  taskId: integer('task_id').references(() => tasks.id),
  siteId: integer('site_id').references(() => workSites.id),
  startedAt: text('started_at').notNull(),
  endedAt: text('ended_at'),
  expectedEndAt: text('expected_end_at'),
}, (table) => [index('idx_status_history_employee_started').on(table.employeeId, table.startedAt)]);

export const attachments = sqliteTable('attachments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id').notNull(),
  fileName: text('file_name').notNull(),
  objectKey: text('object_key').notNull(),
  contentType: text('content_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  uploadedBy: integer('uploaded_by').notNull().references(() => employees.id),
  createdAt: text('created_at').notNull(),
}, (table) => [index('idx_attachments_entity').on(table.entityType, table.entityId)]);

// 직원 현황 전용 FMS. 위의 초기 통합 플랫폼 모델은 활성 FMS route에서 사용하지 않는다.
export const fmsOrganizations = sqliteTable('fms_organizations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  status: text('status', { enum: ['ACTIVE', 'SUSPENDED', 'ARCHIVED'] }).notNull().default('ACTIVE'),
  timezone: text('timezone').notNull().default('Asia/Seoul'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  index('idx_fms_organizations_status_name').on(table.status, table.name),
]);

export const fmsTenantMigrationIssues = sqliteTable('fms_tenant_migration_issues', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tableName: text('table_name').notNull(),
  recordId: integer('record_id').notNull(),
  issue: text('issue').notNull(),
  detectedAt: text('detected_at').notNull(),
}, (table) => [
  uniqueIndex('idx_fms_tenant_migration_issue_record').on(table.tableName, table.recordId, table.issue),
]);

export const fmsCompanies = sqliteTable('fms_companies', {
  id: integer('id').primaryKey(),
  // Existing D1 tables receive this column additively with DEFAULT 1. Runtime triggers enforce the FK.
  organizationId: integer('organization_id').notNull().default(1),
  code: text('code').notNull().unique(),
  name: text('name').notNull().unique(),
  status: text('status', { enum: ['ACTIVE', 'INACTIVE'] }).notNull().default('ACTIVE'),
  timezone: text('timezone').notNull().default('Asia/Seoul'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  index('idx_fms_companies_org_status').on(table.organizationId, table.status, table.name),
]);

export const fmsUsers = sqliteTable('fms_users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  loginId: text('login_id').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  passwordSalt: text('password_salt').notNull(),
  organizationId: integer('organization_id').notNull().default(1),
  companyId: integer('company_id').notNull().references(() => fmsCompanies.id),
  role: text('role', { enum: ['EMPLOYEE', 'ORG_ADMIN', 'PLATFORM_ADMIN'] }).notNull().default('EMPLOYEE'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull().default(false),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  index('idx_fms_users_company_active').on(table.companyId, table.isActive),
  index('idx_fms_users_org_company_active').on(table.organizationId, table.companyId, table.isActive),
  index('idx_fms_users_org_role_active').on(table.organizationId, table.role, table.isActive),
]);

export const fmsOwnerCompanyAccess = sqliteTable('fms_owner_company_access', {
  ownerUserId: integer('owner_user_id').notNull().references(() => fmsUsers.id),
  organizationId: integer('organization_id').notNull().default(1),
  companyId: integer('company_id').notNull().references(() => fmsCompanies.id),
  createdAt: text('created_at').notNull(),
}, (table) => [
  uniqueIndex('idx_fms_owner_company_access_unique').on(table.ownerUserId, table.companyId),
  index('idx_fms_owner_company_access_company').on(table.companyId, table.ownerUserId),
]);

export const dailyStatuses = sqliteTable('daily_statuses', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  organizationId: integer('organization_id').notNull().default(1),
  userId: integer('user_id').notNull().references(() => fmsUsers.id),
  statusDate: text('status_date').notNull(),
  status: text('status', { enum: ['UNREGISTERED', 'WORKING', 'OUTSIDE', 'OFF_WORK', 'LEAVE'] }).notNull(),
  siteName: text('site_name'),
  expectedEndTime: text('expected_end_time'),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  uniqueIndex('idx_daily_statuses_user_date').on(table.userId, table.statusDate),
  index('idx_daily_statuses_date_status').on(table.statusDate, table.status),
  index('idx_daily_statuses_org_date_status').on(table.organizationId, table.statusDate, table.status),
]);

export const dailyStatusHistory = sqliteTable('daily_status_history', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  organizationId: integer('organization_id').notNull().default(1),
  userId: integer('user_id').notNull().references(() => fmsUsers.id),
  statusDate: text('status_date').notNull(),
  status: text('status', {
    enum: ['WORK', 'WORKING', 'OUTSIDE', 'OFF_WORK', 'LEAVE', 'UNREGISTERED'],
  }).notNull(),
  siteName: text('site_name'),
  expectedEndTime: text('expected_end_time'),
  changedByUserId: integer('changed_by_user_id').notNull().references(() => fmsUsers.id),
  createdAt: text('created_at').notNull(),
}, (table) => [
  index('idx_daily_status_history_user_created').on(table.userId, table.createdAt),
  index('idx_daily_status_history_org_created').on(table.organizationId, table.createdAt),
]);

export const employeeStatusEvents = sqliteTable('employee_status_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  organizationId: integer('organization_id').notNull().default(1),
  companyId: integer('company_id').notNull().references(() => fmsCompanies.id),
  employeeId: integer('employee_id').notNull().references(() => fmsUsers.id),
  eventType: text('event_type', {
    enum: ['CLOCK_IN', 'OUTSIDE_START', 'OUTSIDE_END', 'CLOCK_OUT', 'STATUS_RESET'],
  }).notNull(),
  statusDate: text('status_date').notNull(),
  occurredAt: text('occurred_at').notNull(),
  createdAt: text('created_at').notNull(),
  performedByUserId: integer('performed_by_user_id').notNull().references(() => fmsUsers.id),
  source: text('source', { enum: ['EMPLOYEE', 'ADMIN', 'MIGRATION'] }).notNull(),
  note: text('note').notNull().default(''),
  siteName: text('site_name'),
  expectedEndTime: text('expected_end_time'),
  correctionOfEventId: integer('correction_of_event_id')
    .references((): AnySQLiteColumn => employeeStatusEvents.id),
  basisEventId: integer('basis_event_id')
    .references((): AnySQLiteColumn => employeeStatusEvents.id),
  adminOperation: text('admin_operation', {
    enum: ['EVENT_ADD', 'TIME_CORRECTION', 'STATUS_CORRECTION'],
  }),
  requestKey: text('request_key').notNull(),
  legacyHistoryId: integer('legacy_history_id'),
  legacyStatusId: integer('legacy_status_id'),
}, (table) => [
  index('idx_employee_status_events_employee_date').on(table.employeeId, table.statusDate, table.occurredAt),
  index('idx_employee_status_events_company_date').on(table.companyId, table.statusDate, table.eventType),
  index('idx_employee_status_events_org_employee_date')
    .on(table.organizationId, table.employeeId, table.statusDate, table.occurredAt),
  index('idx_employee_status_events_org_company_date')
    .on(table.organizationId, table.companyId, table.statusDate, table.eventType),
  index('idx_employee_status_events_org_date_employee')
    .on(table.organizationId, table.statusDate, table.employeeId, table.occurredAt),
  uniqueIndex('idx_employee_status_events_time_correction_unique')
    .on(table.correctionOfEventId).where(sql`${table.adminOperation} = 'TIME_CORRECTION'`),
  uniqueIndex('idx_employee_status_events_request_key').on(table.requestKey),
  uniqueIndex('idx_employee_status_events_legacy_history').on(table.legacyHistoryId),
  uniqueIndex('idx_employee_status_events_legacy_status').on(table.legacyStatusId),
]);

export const employeeLeaves = sqliteTable('employee_leaves', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  organizationId: integer('organization_id').notNull().default(1),
  companyId: integer('company_id').notNull().references(() => fmsCompanies.id),
  employeeId: integer('employee_id').notNull().references(() => fmsUsers.id),
  leaveDate: text('leave_date').notNull(),
  leaveType: text('leave_type', { enum: ['FULL_DAY', 'AM_HALF', 'PM_HALF'] }).notNull().default('FULL_DAY'),
  source: text('source', { enum: ['EMPLOYEE', 'ADMIN', 'MIGRATION'] }).notNull(),
  createdByUserId: integer('created_by_user_id').notNull().references(() => fmsUsers.id),
  createdAt: text('created_at').notNull(),
  updatedByUserId: integer('updated_by_user_id').references(() => fmsUsers.id),
  updatedAt: text('updated_at').notNull(),
  memo: text('memo').notNull().default(''),
  cancelledByUserId: integer('cancelled_by_user_id').references(() => fmsUsers.id),
  cancelledAt: text('cancelled_at'),
  cancellationReason: text('cancellation_reason'),
  requestKey: text('request_key').notNull(),
  legacyHistoryId: integer('legacy_history_id'),
  legacyStatusId: integer('legacy_status_id'),
}, (table) => [
  index('idx_employee_leaves_company_date').on(table.companyId, table.leaveDate),
  index('idx_employee_leaves_employee_date').on(table.employeeId, table.leaveDate),
  index('idx_employee_leaves_org_employee_date').on(table.organizationId, table.employeeId, table.leaveDate),
  index('idx_employee_leaves_org_company_date').on(table.organizationId, table.companyId, table.leaveDate),
  index('idx_employee_leaves_org_date_employee_active')
    .on(table.organizationId, table.leaveDate, table.employeeId).where(sql`${table.cancelledAt} IS NULL`),
  uniqueIndex('idx_employee_leaves_active_day').on(table.employeeId, table.leaveDate)
    .where(sql`${table.cancelledAt} IS NULL`),
  uniqueIndex('idx_employee_leaves_request_key').on(table.requestKey),
  uniqueIndex('idx_employee_leaves_legacy_history').on(table.legacyHistoryId),
  uniqueIndex('idx_employee_leaves_legacy_status').on(table.legacyStatusId),
]);

export const fmsAuditLogs = sqliteTable('fms_audit_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  organizationId: integer('organization_id').notNull().default(1),
  companyId: integer('company_id').references(() => fmsCompanies.id),
  actorUserId: integer('actor_user_id').notNull().references(() => fmsUsers.id),
  targetType: text('target_type').notNull(),
  targetId: integer('target_id').notNull(),
  action: text('action').notNull(),
  requestKey: text('request_key').notNull(),
  beforeJson: text('before_json').notNull(),
  afterJson: text('after_json').notNull(),
  reason: text('reason').notNull(),
  createdAt: text('created_at').notNull(),
}, (table) => [
  index('idx_fms_audit_logs_actor_created').on(table.actorUserId, table.createdAt),
  index('idx_fms_audit_logs_target_created').on(table.targetType, table.targetId, table.createdAt),
  index('idx_fms_audit_logs_action_created').on(table.action, table.createdAt),
  index('idx_fms_audit_logs_org_created').on(table.organizationId, table.createdAt),
  index('idx_fms_audit_logs_org_action_created').on(table.organizationId, table.action, table.createdAt),
  index('idx_fms_audit_logs_org_target_created')
    .on(table.organizationId, table.targetType, table.targetId, table.createdAt),
  uniqueIndex('idx_fms_audit_logs_request_key').on(table.requestKey),
]);

export const fmsSessions = sqliteTable('fms_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: integer('user_id').notNull().references(() => fmsUsers.id),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
}, (table) => [
  index('idx_fms_sessions_user').on(table.userId),
  index('idx_fms_sessions_expires').on(table.expiresAt),
]);

export const fmsLoginFailures = sqliteTable('fms_login_failures', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  keyHash: text('key_hash').notNull(),
  failedAt: integer('failed_at').notNull(),
}, (table) => [
  index('idx_fms_login_failures_key_time').on(table.keyHash, table.failedAt),
  index('idx_fms_login_failures_failed_at').on(table.failedAt),
]);

export const fmsRequestLimits = sqliteTable('fms_request_limits', {
  keyHash: text('key_hash').notNull(),
  windowStart: integer('window_start').notNull(),
  requestCount: integer('request_count').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  uniqueIndex('idx_fms_request_limits_bucket').on(table.keyHash, table.windowStart),
  index('idx_fms_request_limits_updated').on(table.updatedAt),
]);

export const fmsSystemState = sqliteTable('fms_system_state', {
  id: integer('id').primaryKey(),
  schemaVersion: integer('schema_version').notNull(),
  triggerVersion: integer('trigger_version').notNull().default(0),
  migrationStatus: text('migration_status', { enum: ['MIGRATING', 'READY', 'FAILED'] }).notNull(),
  maintenanceMode: integer('maintenance_mode', { mode: 'boolean' }).notNull().default(false),
  lastActivatedRelease: text('last_activated_release'),
  lastMigrationAt: text('last_migration_at'),
  lastSuccessfulBackupAt: text('last_successful_backup_at'),
  lastBackupStatus: text('last_backup_status'),
  lastRestoreTestAt: text('last_restore_test_at'),
  lastRestoreTestStatus: text('last_restore_test_status'),
  updatedAt: text('updated_at').notNull(),
});
