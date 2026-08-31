import { env } from 'cloudflare:workers';
import {
  APP_VERSION, REQUIRED_SCHEMA_VERSION, REQUIRED_TRIGGER_VERSION,
} from '@/app/lib/app-version';
import { validateNewPassword } from '@/app/lib/password-policy';

export type { DailyStatusCode } from '@/app/lib/fms-domain';
export type AppRole = 'EMPLOYEE' | 'ORG_ADMIN' | 'PLATFORM_ADMIN';
export type OrganizationStatus = 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';

export type AppUser = {
  id: number;
  name: string;
  loginId: string;
  organizationId: number;
  organizationName: string;
  organizationSlug: string;
  organizationStatus: OrganizationStatus;
  organizationTimezone: string;
  companyId: number;
  companyName: string;
  role: AppRole;
  isActive: boolean;
  mustChangePassword: boolean;
};

const SAMJUNG_ORGANIZATION_ID = 1;
const samjungCompanies = [
  [1, 'COMPANY_ENG', '삼정건설이엔지'],
  [2, 'COMPANY_ARCH', '삼정이엔씨건축사사무소'],
  [3, 'COMPANY_ENM', '삼정이엔엠'],
] as const;

let initializationPromise: Promise<void> | null = null;

export const EXPECTED_INTEGRITY_TRIGGERS = [
  'daily_status_history_validate_tenant_v1',
  'daily_statuses_protect_tenant_v1',
  'daily_statuses_validate_tenant_v1',
  'employee_leaves_cancel_immutable',
  'employee_leaves_no_delete',
  'employee_leaves_protect_identity',
  'employee_leaves_protect_tenant_v1',
  'employee_leaves_validate_employee',
  'employee_leaves_validate_target_v2',
  'employee_leaves_validate_tenant_v2',
  'employee_status_events_no_delete',
  'employee_status_events_no_update',
  'employee_status_events_validate_admin_basis_v2',
  'employee_status_events_validate_employee',
  'employee_status_events_validate_target_v2',
  'employee_status_events_validate_tenant_v2',
  'fms_audit_logs_no_delete',
  'fms_audit_logs_no_update',
  'fms_audit_logs_validate_leave_basis_v2',
  'fms_audit_logs_validate_tenant_v1',
  'fms_companies_no_delete_v1',
  'fms_companies_protect_tenant_v1',
  'fms_companies_validate_tenant_v1',
  'fms_organizations_no_delete_v1',
  'fms_organizations_validate_status_update_v1',
  'fms_organizations_validate_status_v1',
  'fms_owner_company_access_protect_tenant_v1',
  'fms_owner_company_access_validate_tenant_v1',
  'fms_users_no_delete_v1',
  'fms_users_protect_tenant_v1',
  'fms_users_validate_tenant_v1',
] as const;

export function getSimpleD1(): D1Database {
  if (!env.DB) throw new Error('D1 binding DB is unavailable');
  return env.DB;
}

export function koreanDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

export function koreanTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

export function koreanDateLabel(date = new Date()) {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
  }).format(date);
}

export async function ensureSimpleDatabase() {
  initializationPromise ??= initializeSimpleDatabase().catch((error) => {
    initializationPromise = null;
    throw error;
  });
  return initializationPromise;
}

export async function getProductionDatabaseReadiness() {
  const placeholders = EXPECTED_INTEGRITY_TRIGGERS.map(() => '?').join(',');
  const row = await getSimpleD1().prepare(`SELECT schema_version, trigger_version, migration_status,
      maintenance_mode, last_activated_release, last_successful_backup_at, last_backup_status,
      last_restore_test_at, last_restore_test_status,
      (SELECT COUNT(*) FROM sqlite_schema WHERE type = 'trigger' AND name IN (${placeholders}))
        AS installed_trigger_count
    FROM fms_system_state WHERE id = 1`)
    .bind(...EXPECTED_INTEGRITY_TRIGGERS).first<Record<string, unknown>>();
  const ready = Boolean(row)
    && Number(row?.schema_version) >= REQUIRED_SCHEMA_VERSION
    && Number(row?.trigger_version) >= REQUIRED_TRIGGER_VERSION
    && row?.migration_status === 'READY'
    && !Boolean(row?.maintenance_mode)
    && Number(row?.installed_trigger_count) === EXPECTED_INTEGRITY_TRIGGERS.length;
  return {
    ready,
    schemaVersion: Number(row?.schema_version ?? 0),
    triggerVersion: Number(row?.trigger_version ?? 0),
    migrationStatus: String(row?.migration_status ?? 'MISSING'),
    maintenanceMode: Boolean(row?.maintenance_mode),
    installedTriggerCount: Number(row?.installed_trigger_count ?? 0),
    lastActivatedRelease: row?.last_activated_release ? String(row.last_activated_release) : null,
    lastSuccessfulBackupAt: row?.last_successful_backup_at ? String(row.last_successful_backup_at) : null,
    lastBackupStatus: row?.last_backup_status ? String(row.last_backup_status) : null,
    lastRestoreTestAt: row?.last_restore_test_at ? String(row.last_restore_test_at) : null,
    lastRestoreTestStatus: row?.last_restore_test_status ? String(row.last_restore_test_status) : null,
  };
}

async function initializeSimpleDatabase() {
  const db = getSimpleD1();
  const managedProduction = process.env.NODE_ENV === 'production'
    && env.FMS_APP_ENVIRONMENT !== 'local-production';
  if (managedProduction) {
    let readiness: Awaited<ReturnType<typeof getProductionDatabaseReadiness>>;
    try {
      readiness = await getProductionDatabaseReadiness();
    } catch {
      throw new Error('PRODUCTION_DATABASE_MIGRATION_REQUIRED');
    }
    if (readiness.ready) return;
    const canPromoteMigration = readiness.schemaVersion === REQUIRED_SCHEMA_VERSION
      && readiness.triggerVersion === 0
      && readiness.migrationStatus === 'MIGRATING'
      && !readiness.maintenanceMode
      && readiness.installedTriggerCount === EXPECTED_INTEGRITY_TRIGGERS.length;
    if (!canPromoteMigration) {
      throw new Error('PRODUCTION_DATABASE_NOT_READY');
    }
    const now = new Date().toISOString();
    await db.prepare(`UPDATE fms_system_state SET trigger_version = ?, migration_status = 'READY',
        last_activated_release = ?, last_migration_at = ?, updated_at = ?
      WHERE id = 1 AND schema_version = ? AND trigger_version = 0
        AND migration_status = 'MIGRATING' AND maintenance_mode = 0`)
      .bind(REQUIRED_TRIGGER_VERSION, APP_VERSION, now, now, REQUIRED_SCHEMA_VERSION).run();
    if (!(await getProductionDatabaseReadiness()).ready) {
      throw new Error('PRODUCTION_DATABASE_ACTIVATION_FAILED');
    }
    return;
  }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_organizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','SUSPENDED','ARCHIVED')),
      timezone TEXT NOT NULL DEFAULT 'Asia/Seoul', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_tenant_migration_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL, record_id INTEGER NOT NULL,
      issue TEXT NOT NULL, detected_at TEXT NOT NULL, UNIQUE(table_name, record_id, issue)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_companies (
      id INTEGER PRIMARY KEY, organization_id INTEGER NOT NULL DEFAULT 1,
      code TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
      timezone TEXT NOT NULL DEFAULT 'Asia/Seoul', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      FOREIGN KEY(organization_id) REFERENCES fms_organizations(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, login_id TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, organization_id INTEGER NOT NULL DEFAULT 1,
      company_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'EMPLOYEE' CHECK(role IN ('EMPLOYEE','ORG_ADMIN','PLATFORM_ADMIN')),
      is_active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0, deleted_at TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      FOREIGN KEY(organization_id) REFERENCES fms_organizations(id),
      FOREIGN KEY(company_id) REFERENCES fms_companies(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS daily_statuses (
      id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL DEFAULT 1,
      user_id INTEGER NOT NULL, status_date TEXT NOT NULL,
      status TEXT NOT NULL, site_name TEXT, expected_end_time TEXT, updated_at TEXT NOT NULL,
      UNIQUE(user_id, status_date), FOREIGN KEY(organization_id) REFERENCES fms_organizations(id),
      FOREIGN KEY(user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS daily_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL DEFAULT 1,
      user_id INTEGER NOT NULL, status_date TEXT NOT NULL,
      status TEXT NOT NULL, site_name TEXT, expected_end_time TEXT, changed_by_user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL, FOREIGN KEY(organization_id) REFERENCES fms_organizations(id),
      FOREIGN KEY(user_id) REFERENCES fms_users(id),
      FOREIGN KEY(changed_by_user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_owner_company_access (
      owner_user_id INTEGER NOT NULL, organization_id INTEGER NOT NULL DEFAULT 1,
      company_id INTEGER NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(owner_user_id, company_id), FOREIGN KEY(owner_user_id) REFERENCES fms_users(id),
      FOREIGN KEY(organization_id) REFERENCES fms_organizations(id),
      FOREIGN KEY(company_id) REFERENCES fms_companies(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS employee_status_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL DEFAULT 1,
      company_id INTEGER NOT NULL, employee_id INTEGER NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('CLOCK_IN','OUTSIDE_START','OUTSIDE_END','CLOCK_OUT','STATUS_RESET')),
      status_date TEXT NOT NULL, occurred_at TEXT NOT NULL, created_at TEXT NOT NULL,
      performed_by_user_id INTEGER NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('EMPLOYEE','ADMIN','MIGRATION')), note TEXT NOT NULL DEFAULT '',
      site_name TEXT, expected_end_time TEXT, correction_of_event_id INTEGER, basis_event_id INTEGER,
      admin_operation TEXT CHECK(admin_operation IN ('EVENT_ADD','TIME_CORRECTION','STATUS_CORRECTION')),
      request_key TEXT NOT NULL UNIQUE,
      legacy_history_id INTEGER UNIQUE, legacy_status_id INTEGER UNIQUE,
      FOREIGN KEY(organization_id) REFERENCES fms_organizations(id),
      FOREIGN KEY(company_id) REFERENCES fms_companies(id), FOREIGN KEY(employee_id) REFERENCES fms_users(id),
      FOREIGN KEY(performed_by_user_id) REFERENCES fms_users(id),
      FOREIGN KEY(correction_of_event_id) REFERENCES employee_status_events(id),
      FOREIGN KEY(basis_event_id) REFERENCES employee_status_events(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS employee_leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL DEFAULT 1,
      company_id INTEGER NOT NULL, employee_id INTEGER NOT NULL,
      leave_date TEXT NOT NULL, leave_type TEXT NOT NULL DEFAULT 'FULL_DAY'
        CHECK(leave_type IN ('FULL_DAY','AM_HALF','PM_HALF')),
      source TEXT NOT NULL CHECK(source IN ('EMPLOYEE','ADMIN','MIGRATION')),
      created_by_user_id INTEGER NOT NULL, created_at TEXT NOT NULL, updated_by_user_id INTEGER,
      updated_at TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '', cancelled_by_user_id INTEGER,
      cancelled_at TEXT, cancellation_reason TEXT,
      request_key TEXT NOT NULL UNIQUE, legacy_history_id INTEGER UNIQUE, legacy_status_id INTEGER UNIQUE,
      FOREIGN KEY(organization_id) REFERENCES fms_organizations(id),
      FOREIGN KEY(company_id) REFERENCES fms_companies(id), FOREIGN KEY(employee_id) REFERENCES fms_users(id),
      FOREIGN KEY(created_by_user_id) REFERENCES fms_users(id), FOREIGN KEY(updated_by_user_id) REFERENCES fms_users(id),
      FOREIGN KEY(cancelled_by_user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, organization_id INTEGER NOT NULL DEFAULT 1,
      company_id INTEGER, actor_user_id INTEGER NOT NULL,
      target_type TEXT NOT NULL, target_id INTEGER NOT NULL, action TEXT NOT NULL, request_key TEXT NOT NULL UNIQUE,
      before_json TEXT NOT NULL, after_json TEXT NOT NULL,
      reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 2 AND 300), created_at TEXT NOT NULL,
      FOREIGN KEY(organization_id) REFERENCES fms_organizations(id),
      FOREIGN KEY(company_id) REFERENCES fms_companies(id), FOREIGN KEY(actor_user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_login_failures (
      id INTEGER PRIMARY KEY AUTOINCREMENT, key_hash TEXT NOT NULL, failed_at INTEGER NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_request_limits (
      key_hash TEXT NOT NULL, window_start INTEGER NOT NULL, request_count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL, PRIMARY KEY(key_hash, window_start)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_system_state (
      id INTEGER PRIMARY KEY CHECK(id = 1), schema_version INTEGER NOT NULL,
      trigger_version INTEGER NOT NULL DEFAULT 0,
      migration_status TEXT NOT NULL CHECK(migration_status IN ('MIGRATING','READY','FAILED')),
      maintenance_mode INTEGER NOT NULL DEFAULT 0 CHECK(maintenance_mode IN (0,1)),
      last_activated_release TEXT, last_migration_at TEXT, last_successful_backup_at TEXT,
      last_backup_status TEXT, last_restore_test_at TEXT, last_restore_test_status TEXT,
      updated_at TEXT NOT NULL
    )`),
  ]);

  await ensureColumn(db, 'fms_companies', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'fms_companies', 'status', "TEXT NOT NULL DEFAULT 'ACTIVE'");
  await ensureColumn(db, 'fms_companies', 'updated_at', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'fms_users', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'fms_users', 'deleted_at', 'TEXT');
  await ensureColumn(db, 'fms_users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'fms_owner_company_access', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'daily_statuses', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'daily_status_history', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'employee_status_events', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'employee_status_events', 'basis_event_id', 'INTEGER');
  await ensureColumn(db, 'employee_status_events', 'admin_operation', 'TEXT');
  await ensureColumn(db, 'employee_leaves', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'employee_leaves', 'cancelled_by_user_id', 'INTEGER REFERENCES fms_users(id)');
  await ensureColumn(db, 'fms_audit_logs', 'organization_id', 'INTEGER NOT NULL DEFAULT 1');

  const now = new Date().toISOString();
  await db.prepare(`INSERT OR IGNORE INTO fms_organizations
    (id, name, slug, status, timezone, created_at, updated_at)
    VALUES (?, '삼정', 'samjung', 'ACTIVE', 'Asia/Seoul', ?, ?)`)
    .bind(SAMJUNG_ORGANIZATION_ID, now, now).run();
  await db.prepare("UPDATE fms_companies SET updated_at = created_at WHERE updated_at = ''").run();
  const legacyOwnerCount = Number((await db.prepare(
    "SELECT COUNT(*) AS count FROM fms_users WHERE role = 'OWNER'",
  ).first<{ count: number }>())?.count ?? 0);
  if (legacyOwnerCount === 1) {
    await db.prepare("UPDATE fms_users SET role = 'PLATFORM_ADMIN' WHERE role = 'OWNER'").run();
  } else if (legacyOwnerCount > 1) {
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
        (table_name, record_id, issue, detected_at)
        SELECT 'fms_users', id, 'PLATFORM_ADMIN_SELECTION_REQUIRED', ?
        FROM fms_users WHERE role = 'OWNER'`).bind(now),
      db.prepare("UPDATE fms_users SET role = 'ORG_ADMIN' WHERE role = 'OWNER'"),
    ]);
  }

  await db.batch([
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_organizations_status_name ON fms_organizations(status, name)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_companies_org_status ON fms_companies(organization_id, status, name)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_users_company_active ON fms_users(company_id, is_active)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_users_org_company_active ON fms_users(organization_id, company_id, is_active)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_users_org_role_active ON fms_users(organization_id, role, is_active)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_statuses_date_status ON daily_statuses(status_date, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_statuses_org_date_status ON daily_statuses(organization_id, status_date, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_status_history_user_created ON daily_status_history(user_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_status_history_org_created ON daily_status_history(organization_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_owner_company_access_company ON fms_owner_company_access(company_id, owner_user_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_status_events_employee_date ON employee_status_events(employee_id, status_date, occurred_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_status_events_company_date ON employee_status_events(company_id, status_date, event_type)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_status_events_org_employee_date ON employee_status_events(organization_id, employee_id, status_date, occurred_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_status_events_org_company_date ON employee_status_events(organization_id, company_id, status_date, event_type)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_status_events_org_date_employee ON employee_status_events(organization_id, status_date, employee_id, occurred_at)'),
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_status_events_time_correction_unique ON employee_status_events(correction_of_event_id) WHERE admin_operation = 'TIME_CORRECTION'"),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_leaves_company_date ON employee_leaves(company_id, leave_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_leaves_employee_date ON employee_leaves(employee_id, leave_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_leaves_org_employee_date ON employee_leaves(organization_id, employee_id, leave_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_leaves_org_company_date ON employee_leaves(organization_id, company_id, leave_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_leaves_org_date_employee_active ON employee_leaves(organization_id, leave_date, employee_id) WHERE cancelled_at IS NULL'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_leaves_active_day ON employee_leaves(employee_id, leave_date) WHERE cancelled_at IS NULL'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_actor_created ON fms_audit_logs(actor_user_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_target_created ON fms_audit_logs(target_type, target_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_action_created ON fms_audit_logs(action, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_org_created ON fms_audit_logs(organization_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_org_action_created ON fms_audit_logs(organization_id, action, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_org_target_created ON fms_audit_logs(organization_id, target_type, target_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_sessions_user ON fms_sessions(user_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_sessions_expires ON fms_sessions(expires_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_login_failures_key_time ON fms_login_failures(key_hash, failed_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_login_failures_failed_at ON fms_login_failures(failed_at)'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_fms_request_limits_bucket ON fms_request_limits(key_hash, window_start)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_request_limits_updated ON fms_request_limits(updated_at)'),
  ]);

  await db.batch([
    db.prepare('DROP TRIGGER IF EXISTS employee_status_events_validate_target'),
    db.prepare('DROP TRIGGER IF EXISTS employee_status_events_validate_target_v2'),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_target_v2
      BEFORE INSERT ON employee_status_events
      BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_users u JOIN fms_companies c ON c.id = NEW.company_id
          WHERE u.id = NEW.employee_id AND u.role = 'EMPLOYEE'
            AND u.organization_id = NEW.organization_id AND c.organization_id = NEW.organization_id
            AND (
              (NEW.source != 'ADMIN' AND u.company_id = NEW.company_id)
              OR (NEW.source = 'ADMIN' AND NEW.correction_of_event_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM employee_status_events original
                WHERE original.id = NEW.correction_of_event_id
                  AND original.organization_id = NEW.organization_id
                  AND original.employee_id = NEW.employee_id AND original.company_id = NEW.company_id
                  AND original.status_date = NEW.status_date
              ))
              OR (NEW.source = 'ADMIN' AND NEW.correction_of_event_id IS NULL
                AND NEW.basis_event_id IS NOT NULL AND EXISTS (
                  SELECT 1 FROM employee_status_events basis
                  WHERE basis.id = NEW.basis_event_id AND basis.organization_id = NEW.organization_id
                    AND basis.employee_id = NEW.employee_id AND basis.company_id = NEW.company_id
                    AND basis.status_date = NEW.status_date
                ))
              OR (NEW.source = 'ADMIN' AND NEW.correction_of_event_id IS NULL
                AND NEW.basis_event_id IS NULL AND (
                  u.company_id = NEW.company_id OR EXISTS (
                    SELECT 1 FROM employee_leaves leave_record
                    WHERE leave_record.organization_id = NEW.organization_id
                      AND leave_record.employee_id = NEW.employee_id
                      AND leave_record.company_id = NEW.company_id
                      AND leave_record.leave_date = NEW.status_date
                      AND leave_record.cancelled_at IS NULL
                  )
                ))
            )
        ) THEN RAISE(ABORT, 'STATUS_EVENT_TARGET_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_employee
      BEFORE INSERT ON employee_status_events WHEN NEW.source = 'EMPLOYEE'
      BEGIN
        SELECT CASE WHEN NEW.performed_by_user_id != NEW.employee_id
          OR NEW.event_type NOT IN ('CLOCK_IN','OUTSIDE_START','OUTSIDE_END','CLOCK_OUT')
          THEN RAISE(ABORT, 'EMPLOYEE_EVENT_IDENTITY_MISMATCH') END;
        SELECT CASE WHEN EXISTS (
          SELECT 1 FROM employee_leaves l WHERE l.employee_id = NEW.employee_id
            AND l.leave_date = NEW.status_date AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
        ) THEN RAISE(ABORT, 'EMPLOYEE_ON_LEAVE') END;
        SELECT CASE
          WHEN NEW.event_type = 'CLOCK_IN' AND COALESCE((
            SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
              WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
            FROM employee_status_events WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
            ORDER BY occurred_at DESC, id DESC LIMIT 1
          ), 'UNREGISTERED') != 'UNREGISTERED' THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
          WHEN NEW.event_type = 'OUTSIDE_START' AND COALESCE((
            SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
              WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
            FROM employee_status_events WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
            ORDER BY occurred_at DESC, id DESC LIMIT 1
          ), 'UNREGISTERED') != 'WORKING' THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
          WHEN NEW.event_type = 'OUTSIDE_END' AND COALESCE((
            SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
              WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
            FROM employee_status_events WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
            ORDER BY occurred_at DESC, id DESC LIMIT 1
          ), 'UNREGISTERED') != 'OUTSIDE' THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
          WHEN NEW.event_type = 'CLOCK_OUT' AND COALESCE((
            SELECT CASE event_type WHEN 'CLOCK_IN' THEN 'WORKING' WHEN 'OUTSIDE_START' THEN 'OUTSIDE'
              WHEN 'OUTSIDE_END' THEN 'WORKING' WHEN 'CLOCK_OUT' THEN 'OFF_WORK' ELSE 'UNREGISTERED' END
            FROM employee_status_events WHERE employee_id = NEW.employee_id AND status_date = NEW.status_date
            ORDER BY occurred_at DESC, id DESC LIMIT 1
          ), 'UNREGISTERED') NOT IN ('WORKING', 'OUTSIDE') THEN RAISE(ABORT, 'INVALID_STATUS_TRANSITION')
        END;
      END`),
    db.prepare('DROP TRIGGER IF EXISTS employee_status_events_validate_admin_basis'),
    db.prepare('DROP TRIGGER IF EXISTS employee_status_events_validate_admin_basis_v2'),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_admin_basis_v2
      BEFORE INSERT ON employee_status_events WHEN NEW.source = 'ADMIN'
      BEGIN
        SELECT CASE WHEN COALESCE(NEW.basis_event_id, NEW.correction_of_event_id, -1) != COALESCE((
          SELECT e.id FROM employee_status_events e
          WHERE e.organization_id = NEW.organization_id AND e.employee_id = NEW.employee_id
            AND e.status_date = NEW.status_date
          ORDER BY e.created_at DESC, e.id DESC LIMIT 1
        ), -1) THEN RAISE(ABORT, 'STALE_ADMIN_CORRECTION') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_validate_employee
      BEFORE INSERT ON employee_leaves WHEN NEW.source = 'EMPLOYEE'
      BEGIN
        SELECT CASE WHEN NEW.created_by_user_id != NEW.employee_id
          THEN RAISE(ABORT, 'EMPLOYEE_LEAVE_IDENTITY_MISMATCH') END;
        SELECT CASE WHEN EXISTS (
          SELECT 1 FROM employee_status_events e WHERE e.employee_id = NEW.employee_id AND e.status_date = NEW.leave_date
        ) THEN RAISE(ABORT, 'LEAVE_AFTER_STATUS_EVENT') END;
      END`),
    db.prepare('DROP TRIGGER IF EXISTS employee_leaves_validate_target'),
    db.prepare('DROP TRIGGER IF EXISTS employee_leaves_validate_target_v2'),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_validate_target_v2
      BEFORE INSERT ON employee_leaves
      BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_users u JOIN fms_companies c ON c.id = NEW.company_id
          WHERE u.id = NEW.employee_id AND u.role = 'EMPLOYEE'
            AND u.organization_id = NEW.organization_id AND c.organization_id = NEW.organization_id
            AND (
              (NEW.source != 'ADMIN' AND u.company_id = NEW.company_id)
              OR (NEW.source = 'ADMIN' AND EXISTS (
                SELECT 1 FROM employee_status_events e
                WHERE e.organization_id = NEW.organization_id AND e.employee_id = NEW.employee_id
                  AND e.company_id = NEW.company_id AND e.status_date = NEW.leave_date
              ))
              OR (NEW.source = 'ADMIN' AND NOT EXISTS (
                SELECT 1 FROM employee_status_events e
                WHERE e.organization_id = NEW.organization_id AND e.employee_id = NEW.employee_id
                  AND e.status_date = NEW.leave_date
              ) AND u.company_id = NEW.company_id)
            )
        ) THEN RAISE(ABORT, 'LEAVE_TARGET_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_protect_identity
      BEFORE UPDATE ON employee_leaves WHEN
        NEW.company_id IS NOT OLD.company_id OR NEW.employee_id IS NOT OLD.employee_id
        OR NEW.leave_date IS NOT OLD.leave_date OR NEW.leave_type IS NOT OLD.leave_type
        OR NEW.source IS NOT OLD.source OR NEW.created_by_user_id IS NOT OLD.created_by_user_id
        OR NEW.created_at IS NOT OLD.created_at OR NEW.request_key IS NOT OLD.request_key
        OR NEW.legacy_history_id IS NOT OLD.legacy_history_id OR NEW.legacy_status_id IS NOT OLD.legacy_status_id
        OR (NEW.cancelled_at IS NOT NULL AND NEW.cancelled_by_user_id IS NULL)
      BEGIN SELECT RAISE(ABORT, 'LEAVE_IDENTITY_IMMUTABLE'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_cancel_immutable
      BEFORE UPDATE ON employee_leaves WHEN OLD.cancelled_at IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'LEAVE_CANCEL_IMMUTABLE'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_no_delete
      BEFORE DELETE ON employee_leaves BEGIN SELECT RAISE(ABORT, 'LEAVE_DELETE_FORBIDDEN'); END`),
    db.prepare('DROP TRIGGER IF EXISTS fms_audit_logs_validate_leave_basis'),
    db.prepare('DROP TRIGGER IF EXISTS fms_audit_logs_validate_leave_basis_v2'),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_audit_logs_validate_leave_basis_v2
      BEFORE INSERT ON fms_audit_logs
      WHEN NEW.action IN ('LEAVE_REGISTER','LEAVE_UPDATE','LEAVE_CANCEL')
      BEGIN
        SELECT CASE WHEN COALESCE(
          CAST(json_extract(NEW.before_json, '$.eventRevisionId') AS INTEGER),
          CAST(json_extract(NEW.before_json, '$.eventId') AS INTEGER), -1)
          != COALESCE((
            SELECT e.id FROM employee_status_events e
            WHERE e.organization_id = NEW.organization_id AND e.employee_id = NEW.target_id
              AND e.status_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
            ORDER BY e.created_at DESC, e.id DESC LIMIT 1
          ), -1)
          THEN RAISE(ABORT, 'STALE_LEAVE_CORRECTION') END;
        SELECT CASE WHEN
          COALESCE(CAST(json_extract(NEW.before_json, '$.leaveId') AS INTEGER), -1)
            != COALESCE((
              SELECT l.id FROM employee_leaves l
              WHERE l.organization_id = NEW.organization_id AND l.employee_id = NEW.target_id
                AND l.leave_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
                AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
              ORDER BY l.id DESC LIMIT 1
            ), -1)
          OR COALESCE(CAST(json_extract(NEW.before_json, '$.leaveUpdatedAt') AS TEXT), '')
            != COALESCE((
              SELECT l.updated_at FROM employee_leaves l
              WHERE l.organization_id = NEW.organization_id AND l.employee_id = NEW.target_id
                AND l.leave_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
                AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
              ORDER BY l.id DESC LIMIT 1
            ), '')
          THEN RAISE(ABORT, 'STALE_LEAVE_CORRECTION') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_no_update
      BEFORE UPDATE ON employee_status_events BEGIN SELECT RAISE(ABORT, 'STATUS_EVENTS_IMMUTABLE'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_no_delete
      BEFORE DELETE ON employee_status_events BEGIN SELECT RAISE(ABORT, 'STATUS_EVENTS_IMMUTABLE'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_audit_logs_no_update
      BEFORE UPDATE ON fms_audit_logs BEGIN SELECT RAISE(ABORT, 'AUDIT_LOGS_IMMUTABLE'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_audit_logs_no_delete
      BEFORE DELETE ON fms_audit_logs BEGIN SELECT RAISE(ABORT, 'AUDIT_LOGS_IMMUTABLE'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_organizations_validate_status_v1
      BEFORE INSERT ON fms_organizations WHEN NEW.status NOT IN ('ACTIVE','SUSPENDED','ARCHIVED')
      BEGIN SELECT RAISE(ABORT, 'INVALID_ORGANIZATION_STATUS'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_organizations_validate_status_update_v1
      BEFORE UPDATE ON fms_organizations WHEN NEW.status NOT IN ('ACTIVE','SUSPENDED','ARCHIVED')
      BEGIN SELECT RAISE(ABORT, 'INVALID_ORGANIZATION_STATUS'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_organizations_no_delete_v1
      BEFORE DELETE ON fms_organizations BEGIN SELECT RAISE(ABORT, 'ORGANIZATION_DELETE_FORBIDDEN'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_companies_validate_tenant_v1
      BEFORE INSERT ON fms_companies BEGIN
        SELECT CASE WHEN NEW.status NOT IN ('ACTIVE','INACTIVE')
          THEN RAISE(ABORT, 'INVALID_COMPANY_STATUS') END;
        SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM fms_organizations o WHERE o.id = NEW.organization_id)
          THEN RAISE(ABORT, 'COMPANY_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_companies_protect_tenant_v1
      BEFORE UPDATE ON fms_companies BEGIN
        SELECT CASE WHEN NEW.organization_id != OLD.organization_id
          THEN RAISE(ABORT, 'COMPANY_ORGANIZATION_IMMUTABLE') END;
        SELECT CASE WHEN NEW.status NOT IN ('ACTIVE','INACTIVE')
          THEN RAISE(ABORT, 'INVALID_COMPANY_STATUS') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_companies_no_delete_v1
      BEFORE DELETE ON fms_companies BEGIN SELECT RAISE(ABORT, 'COMPANY_DELETE_FORBIDDEN'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_users_validate_tenant_v1
      BEFORE INSERT ON fms_users BEGIN
        SELECT CASE WHEN NEW.role NOT IN ('EMPLOYEE','ORG_ADMIN','PLATFORM_ADMIN')
          THEN RAISE(ABORT, 'INVALID_USER_ROLE') END;
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_companies c WHERE c.id = NEW.company_id
            AND c.organization_id = NEW.organization_id
        ) THEN RAISE(ABORT, 'USER_COMPANY_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_users_protect_tenant_v1
      BEFORE UPDATE ON fms_users BEGIN
        SELECT CASE WHEN NEW.organization_id != OLD.organization_id
          THEN RAISE(ABORT, 'USER_ORGANIZATION_IMMUTABLE') END;
        SELECT CASE WHEN NEW.role NOT IN ('EMPLOYEE','ORG_ADMIN','PLATFORM_ADMIN')
          THEN RAISE(ABORT, 'INVALID_USER_ROLE') END;
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_companies c WHERE c.id = NEW.company_id
            AND c.organization_id = NEW.organization_id
        ) THEN RAISE(ABORT, 'USER_COMPANY_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_users_no_delete_v1
      BEFORE DELETE ON fms_users BEGIN SELECT RAISE(ABORT, 'USER_DELETE_FORBIDDEN'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_owner_company_access_validate_tenant_v1
      BEFORE INSERT ON fms_owner_company_access BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_users u JOIN fms_companies c ON c.id = NEW.company_id
          WHERE u.id = NEW.owner_user_id AND u.role IN ('ORG_ADMIN','PLATFORM_ADMIN')
            AND u.organization_id = NEW.organization_id AND c.organization_id = NEW.organization_id
        ) THEN RAISE(ABORT, 'ADMIN_COMPANY_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_owner_company_access_protect_tenant_v1
      BEFORE UPDATE ON fms_owner_company_access BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_users u JOIN fms_companies c ON c.id = NEW.company_id
          WHERE u.id = NEW.owner_user_id AND u.role IN ('ORG_ADMIN','PLATFORM_ADMIN')
            AND u.organization_id = NEW.organization_id AND c.organization_id = NEW.organization_id
        ) THEN RAISE(ABORT, 'ADMIN_COMPANY_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS daily_statuses_validate_tenant_v1
      BEFORE INSERT ON daily_statuses BEGIN
        SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM fms_users u WHERE u.id = NEW.user_id
          AND u.organization_id = NEW.organization_id)
          THEN RAISE(ABORT, 'DAILY_STATUS_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS daily_statuses_protect_tenant_v1
      BEFORE UPDATE ON daily_statuses WHEN NEW.organization_id != OLD.organization_id
        OR NOT EXISTS (SELECT 1 FROM fms_users u WHERE u.id = NEW.user_id
          AND u.organization_id = NEW.organization_id)
      BEGIN SELECT RAISE(ABORT, 'DAILY_STATUS_ORGANIZATION_MISMATCH'); END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS daily_status_history_validate_tenant_v1
      BEFORE INSERT ON daily_status_history BEGIN
        SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM fms_users u WHERE u.id = NEW.user_id
          AND u.organization_id = NEW.organization_id)
          THEN RAISE(ABORT, 'STATUS_HISTORY_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM fms_users u WHERE u.id = NEW.changed_by_user_id
          AND (u.organization_id = NEW.organization_id OR u.role = 'PLATFORM_ADMIN'))
          THEN RAISE(ABORT, 'STATUS_HISTORY_ACTOR_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare('DROP TRIGGER IF EXISTS employee_status_events_validate_tenant_v1'),
    db.prepare('DROP TRIGGER IF EXISTS employee_status_events_validate_tenant_v2'),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_tenant_v2
      BEFORE INSERT ON employee_status_events BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_companies c JOIN fms_users employee ON employee.id = NEW.employee_id
          JOIN fms_users actor ON actor.id = NEW.performed_by_user_id
          WHERE c.id = NEW.company_id AND c.organization_id = NEW.organization_id
            AND employee.organization_id = NEW.organization_id
            AND (actor.organization_id = NEW.organization_id OR actor.role = 'PLATFORM_ADMIN')
        ) THEN RAISE(ABORT, 'STATUS_EVENT_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.correction_of_event_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM employee_status_events basis WHERE basis.id = NEW.correction_of_event_id
            AND basis.organization_id = NEW.organization_id AND basis.employee_id = NEW.employee_id
        ) THEN RAISE(ABORT, 'STATUS_EVENT_CORRECTION_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.basis_event_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM employee_status_events basis WHERE basis.id = NEW.basis_event_id
            AND basis.organization_id = NEW.organization_id AND basis.employee_id = NEW.employee_id
        ) THEN RAISE(ABORT, 'STATUS_EVENT_BASIS_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.admin_operation IS NOT NULL
          AND NEW.admin_operation NOT IN ('EVENT_ADD','TIME_CORRECTION','STATUS_CORRECTION')
          THEN RAISE(ABORT, 'INVALID_ADMIN_OPERATION') END;
        SELECT CASE WHEN NEW.source != 'ADMIN' AND (
          NEW.admin_operation IS NOT NULL OR NEW.basis_event_id IS NOT NULL
          OR NEW.correction_of_event_id IS NOT NULL
        ) THEN RAISE(ABORT, 'ADMIN_FIELDS_REQUIRE_ADMIN_SOURCE') END;
        SELECT CASE WHEN NEW.admin_operation = 'EVENT_ADD' AND NEW.correction_of_event_id IS NOT NULL
          THEN RAISE(ABORT, 'EVENT_ADD_CANNOT_REPLACE') END;
        SELECT CASE WHEN NEW.admin_operation = 'TIME_CORRECTION' AND (
          NEW.correction_of_event_id IS NULL OR NEW.basis_event_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM employee_status_events original
            WHERE original.id = NEW.correction_of_event_id
              AND original.organization_id = NEW.organization_id
              AND original.employee_id = NEW.employee_id AND original.company_id = NEW.company_id
              AND original.status_date = NEW.status_date AND original.event_type = NEW.event_type
              AND original.site_name IS NEW.site_name
              AND original.expected_end_time IS NEW.expected_end_time
          )
        ) THEN RAISE(ABORT, 'INVALID_TIME_CORRECTION') END;
      END`),
    db.prepare('DROP TRIGGER IF EXISTS employee_leaves_validate_tenant_v1'),
    db.prepare('DROP TRIGGER IF EXISTS employee_leaves_validate_tenant_v2'),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_validate_tenant_v2
      BEFORE INSERT ON employee_leaves BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_companies c JOIN fms_users employee ON employee.id = NEW.employee_id
          JOIN fms_users actor ON actor.id = NEW.created_by_user_id
          WHERE c.id = NEW.company_id AND c.organization_id = NEW.organization_id
            AND employee.organization_id = NEW.organization_id
            AND (actor.organization_id = NEW.organization_id OR actor.role = 'PLATFORM_ADMIN')
        ) THEN RAISE(ABORT, 'LEAVE_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_protect_tenant_v1
      BEFORE UPDATE ON employee_leaves BEGIN
        SELECT CASE WHEN NEW.organization_id != OLD.organization_id
          THEN RAISE(ABORT, 'LEAVE_ORGANIZATION_IMMUTABLE') END;
        SELECT CASE WHEN NEW.updated_by_user_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM fms_users u WHERE u.id = NEW.updated_by_user_id
            AND (u.organization_id = NEW.organization_id OR u.role = 'PLATFORM_ADMIN')
        ) THEN RAISE(ABORT, 'LEAVE_ACTOR_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.cancelled_by_user_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM fms_users u WHERE u.id = NEW.cancelled_by_user_id
            AND (u.organization_id = NEW.organization_id OR u.role = 'PLATFORM_ADMIN')
        ) THEN RAISE(ABORT, 'LEAVE_ACTOR_ORGANIZATION_MISMATCH') END;
      END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_audit_logs_validate_tenant_v1
      BEFORE INSERT ON fms_audit_logs BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_users actor WHERE actor.id = NEW.actor_user_id
            AND (actor.organization_id = NEW.organization_id OR actor.role = 'PLATFORM_ADMIN')
        ) THEN RAISE(ABORT, 'AUDIT_ACTOR_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.company_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM fms_companies c WHERE c.id = NEW.company_id
            AND c.organization_id = NEW.organization_id
        ) THEN RAISE(ABORT, 'AUDIT_COMPANY_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.target_type LIKE 'EMPLOYEE%' AND NOT EXISTS (
          SELECT 1 FROM fms_users target WHERE target.id = NEW.target_id
            AND target.organization_id = NEW.organization_id
        ) THEN RAISE(ABORT, 'AUDIT_TARGET_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.target_type = 'COMPANY' AND NOT EXISTS (
          SELECT 1 FROM fms_companies target WHERE target.id = NEW.target_id
            AND target.organization_id = NEW.organization_id
        ) THEN RAISE(ABORT, 'AUDIT_TARGET_ORGANIZATION_MISMATCH') END;
        SELECT CASE WHEN NEW.target_type = 'ORGANIZATION' AND NEW.target_id != NEW.organization_id
          THEN RAISE(ABORT, 'AUDIT_TARGET_ORGANIZATION_MISMATCH') END;
      END`),
  ]);

  await db.batch(samjungCompanies.map(([id, code, name]) =>
    db.prepare(`INSERT OR IGNORE INTO fms_companies
      (id, organization_id, code, name, status, timezone, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'ACTIVE', 'Asia/Seoul', ?, ?)`)
      .bind(id, SAMJUNG_ORGANIZATION_ID, code, name, now, now),
  ));

  const existingOwner = await db.prepare("SELECT id FROM fms_users WHERE role = 'PLATFORM_ADMIN' OR login_id = 'owner' LIMIT 1").first();
  if (!existingOwner) {
    const ownerPassword = env.FMS_OWNER_PASSWORD ?? '';
    const passwordIssue = validateNewPassword(ownerPassword, 'owner');
    if (passwordIssue) {
      throw new Error(`FMS_OWNER_PASSWORD configuration error: ${passwordIssue}`);
    }
    const { salt, hash } = await createPassword(ownerPassword);
    await db.prepare(`INSERT INTO fms_users
      (id, name, login_id, password_hash, password_salt, organization_id, company_id, role,
        is_active, must_change_password, created_at, updated_at)
      VALUES (1, '사장님', 'owner', ?, ?, ?, 1, 'PLATFORM_ADMIN', 1, 0, ?, ?)`)
      .bind(hash, salt, SAMJUNG_ORGANIZATION_ID, now, now).run();
  }

  await db.prepare(`INSERT OR IGNORE INTO fms_owner_company_access
      (owner_user_id, organization_id, company_id, created_at)
    SELECT u.id, u.organization_id, c.id, ? FROM fms_users u
    JOIN fms_companies c ON c.organization_id = u.organization_id
    WHERE u.role IN ('ORG_ADMIN','PLATFORM_ADMIN') AND u.login_id = 'owner'
      AND u.deleted_at IS NULL`).bind(now).run();

  await recordTenantMigrationIssues(db, now);
  await backfillOperationData(db);
  await db.prepare(`INSERT OR IGNORE INTO fms_audit_logs
      (organization_id, company_id, actor_user_id, target_type, target_id, action, request_key,
        before_json, after_json, reason, created_at)
    SELECT ?, NULL, u.id, 'ORGANIZATION', ?, 'COMMERCIAL_PHASE2_MIGRATION',
      'system_commercial_phase2_migration', '{}',
      '{"organization":"삼정","status":"ACTIVE"}', '상용 Phase 2 조직 이관', ?
    FROM fms_users u WHERE u.role = 'PLATFORM_ADMIN' ORDER BY u.id LIMIT 1`)
    .bind(SAMJUNG_ORGANIZATION_ID, SAMJUNG_ORGANIZATION_ID, now).run();
  await db.prepare(`INSERT INTO fms_system_state
      (id, schema_version, trigger_version, migration_status, maintenance_mode,
        last_activated_release, last_migration_at, updated_at)
    VALUES (1, ?, ?, 'READY', 0, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET schema_version = excluded.schema_version,
      trigger_version = excluded.trigger_version, migration_status = 'READY',
      last_activated_release = excluded.last_activated_release,
      last_migration_at = excluded.last_migration_at, updated_at = excluded.updated_at`)
    .bind(REQUIRED_SCHEMA_VERSION, REQUIRED_TRIGGER_VERSION, APP_VERSION, now, now).run();
}

async function ensureColumn(db: D1Database, table: string, column: string, definition: string) {
  const columns = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  if (!columns.results.some((item) => item.name === column)) {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
  }
}

async function recordTenantMigrationIssues(db: D1Database, detectedAt: string) {
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
      (table_name, record_id, issue, detected_at)
      SELECT 'fms_users', u.id, 'COMPANY_ORGANIZATION_MISMATCH', ? FROM fms_users u
      LEFT JOIN fms_companies c ON c.id = u.company_id
      WHERE c.id IS NULL OR c.organization_id != u.organization_id`).bind(detectedAt),
    db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
      (table_name, record_id, issue, detected_at)
      SELECT 'fms_owner_company_access', a.rowid, 'ADMIN_COMPANY_ORGANIZATION_MISMATCH', ?
      FROM fms_owner_company_access a
      LEFT JOIN fms_users u ON u.id = a.owner_user_id
      LEFT JOIN fms_companies c ON c.id = a.company_id
      WHERE u.id IS NULL OR c.id IS NULL OR u.organization_id != a.organization_id
        OR c.organization_id != a.organization_id`).bind(detectedAt),
    db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
      (table_name, record_id, issue, detected_at)
      SELECT 'daily_statuses', d.id, 'DAILY_STATUS_TENANT_LINK_MISMATCH', ?
      FROM daily_statuses d LEFT JOIN fms_users u ON u.id = d.user_id
      WHERE u.id IS NULL OR u.organization_id != d.organization_id`).bind(detectedAt),
    db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
      (table_name, record_id, issue, detected_at)
      SELECT 'daily_status_history', h.id, 'STATUS_HISTORY_TENANT_LINK_MISMATCH', ?
      FROM daily_status_history h
      LEFT JOIN fms_users target ON target.id = h.user_id
      LEFT JOIN fms_users actor ON actor.id = h.changed_by_user_id
      WHERE target.id IS NULL OR actor.id IS NULL OR target.organization_id != h.organization_id
        OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != h.organization_id)`).bind(detectedAt),
    db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
      (table_name, record_id, issue, detected_at)
      SELECT 'employee_status_events', e.id, 'EVENT_TENANT_LINK_MISMATCH', ?
      FROM employee_status_events e
      LEFT JOIN fms_users employee ON employee.id = e.employee_id
      LEFT JOIN fms_users actor ON actor.id = e.performed_by_user_id
      LEFT JOIN fms_companies c ON c.id = e.company_id
      WHERE employee.id IS NULL OR actor.id IS NULL OR c.id IS NULL
        OR employee.organization_id != e.organization_id OR c.organization_id != e.organization_id
        OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != e.organization_id)`).bind(detectedAt),
    db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
      (table_name, record_id, issue, detected_at)
      SELECT 'employee_leaves', l.id, 'LEAVE_TENANT_LINK_MISMATCH', ? FROM employee_leaves l
      LEFT JOIN fms_users employee ON employee.id = l.employee_id
      LEFT JOIN fms_users actor ON actor.id = l.created_by_user_id
      LEFT JOIN fms_companies c ON c.id = l.company_id
      WHERE employee.id IS NULL OR actor.id IS NULL OR c.id IS NULL
        OR employee.organization_id != l.organization_id OR c.organization_id != l.organization_id
        OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != l.organization_id)`).bind(detectedAt),
    db.prepare(`INSERT OR IGNORE INTO fms_tenant_migration_issues
      (table_name, record_id, issue, detected_at)
      SELECT 'fms_audit_logs', a.id, 'AUDIT_TENANT_LINK_MISMATCH', ? FROM fms_audit_logs a
      LEFT JOIN fms_users actor ON actor.id = a.actor_user_id
      LEFT JOIN fms_companies c ON c.id = a.company_id
      WHERE actor.id IS NULL OR (a.company_id IS NOT NULL AND c.id IS NULL)
        OR (actor.role != 'PLATFORM_ADMIN' AND actor.organization_id != a.organization_id)
        OR (c.id IS NOT NULL AND c.organization_id != a.organization_id)`).bind(detectedAt),
  ]);
}

async function backfillOperationData(db: D1Database) {
  const completed = await db.prepare(`SELECT 1 AS done FROM fms_audit_logs
    WHERE request_key = 'system_core_operation_phase1_backfill' LIMIT 1`).first();
  if (completed) return;
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO employee_status_events
      (company_id, employee_id, event_type, status_date, occurred_at, created_at, performed_by_user_id,
        source, note, site_name, expected_end_time, request_key, legacy_history_id)
      WITH ordered AS (
        SELECT h.*, LAG(h.status) OVER (
          PARTITION BY h.user_id, h.status_date ORDER BY h.created_at, h.id
        ) AS previous_status
        FROM daily_status_history h
      )
      SELECT u.company_id, h.user_id,
        CASE
          WHEN h.status = 'OUTSIDE' THEN 'OUTSIDE_START'
          WHEN h.status IN ('OFF_WORK', 'OFFWORK') THEN 'CLOCK_OUT'
          WHEN h.status = 'UNREGISTERED' THEN 'STATUS_RESET'
          WHEN h.status IN ('WORK', 'WORKING') AND h.previous_status = 'OUTSIDE' THEN 'OUTSIDE_END'
          ELSE 'CLOCK_IN'
        END,
        h.status_date, h.created_at, h.created_at, h.changed_by_user_id, 'MIGRATION',
        '기존 상태 변경 기록 이관', h.site_name, h.expected_end_time,
        'legacy_history_' || h.id, h.id
      FROM ordered h JOIN fms_users u ON u.id = h.user_id
      WHERE h.status IN ('WORK','WORKING','OUTSIDE','OFF_WORK','OFFWORK','UNREGISTERED')
        AND (
          h.previous_status IS NULL
          OR (h.status = 'OUTSIDE' AND h.previous_status != 'OUTSIDE')
          OR (h.status IN ('WORK','WORKING') AND h.previous_status NOT IN ('WORK','WORKING'))
          OR (h.status IN ('OFF_WORK','OFFWORK') AND h.previous_status NOT IN ('OFF_WORK','OFFWORK'))
          OR (h.status = 'UNREGISTERED' AND h.previous_status != 'UNREGISTERED')
        )`),
    db.prepare(`INSERT OR IGNORE INTO employee_status_events
      (company_id, employee_id, event_type, status_date, occurred_at, created_at, performed_by_user_id,
        source, note, site_name, expected_end_time, request_key, legacy_status_id)
      SELECT u.company_id, d.user_id,
        CASE d.status WHEN 'OUTSIDE' THEN 'OUTSIDE_START' WHEN 'OFF_WORK' THEN 'CLOCK_OUT'
          WHEN 'OFFWORK' THEN 'CLOCK_OUT' ELSE 'CLOCK_IN' END,
        d.status_date, d.updated_at, d.updated_at, d.user_id, 'MIGRATION',
        '기존 일일 상태 이관', d.site_name, d.expected_end_time, 'legacy_status_' || d.id, d.id
      FROM daily_statuses d JOIN fms_users u ON u.id = d.user_id
      WHERE d.status IN ('WORK','WORKING','OUTSIDE','OFF_WORK','OFFWORK') AND NOT EXISTS (
        SELECT 1 FROM employee_status_events e WHERE e.employee_id = d.user_id AND e.status_date = d.status_date
      )`),
    db.prepare(`INSERT OR IGNORE INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id, created_at,
        updated_by_user_id, updated_at, memo, cancelled_by_user_id, cancelled_at,
        cancellation_reason, request_key, legacy_history_id)
      WITH first_leave AS (
        SELECT h.*, ROW_NUMBER() OVER (
          PARTITION BY h.user_id, h.status_date ORDER BY h.created_at, h.id
        ) AS leave_rank
        FROM daily_status_history h WHERE h.status = 'LEAVE'
      ), latest_history AS (
        SELECT h.*, ROW_NUMBER() OVER (
          PARTITION BY h.user_id, h.status_date ORDER BY h.created_at DESC, h.id DESC
        ) AS history_rank
        FROM daily_status_history h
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
      JOIN fms_users u ON u.id = first.user_id
      LEFT JOIN daily_statuses current ON current.user_id = first.user_id
        AND current.status_date = first.status_date
      LEFT JOIN latest_history latest ON latest.user_id = first.user_id
        AND latest.status_date = first.status_date AND latest.history_rank = 1
      WHERE first.leave_rank = 1`),
    db.prepare(`INSERT OR IGNORE INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id, created_at,
        updated_by_user_id, updated_at, memo, request_key, legacy_status_id)
      SELECT u.company_id, d.user_id, d.status_date, 'FULL_DAY', 'MIGRATION', d.user_id, d.updated_at,
        d.user_id, d.updated_at, '기존 휴가 상태 이관', 'legacy_leave_status_' || d.id, d.id
      FROM daily_statuses d JOIN fms_users u ON u.id = d.user_id
      WHERE d.status = 'LEAVE' AND NOT EXISTS (
        SELECT 1 FROM employee_leaves l WHERE l.employee_id = d.user_id AND l.leave_date = d.status_date
          AND l.cancelled_at IS NULL
      )`),
    db.prepare("UPDATE daily_statuses SET status = 'WORKING' WHERE status = 'WORK'"),
    db.prepare(`INSERT OR IGNORE INTO fms_audit_logs
      (organization_id, company_id, actor_user_id, target_type, target_id, action, request_key,
        before_json, after_json, reason, created_at)
      SELECT u.organization_id, NULL, u.id, 'SYSTEM_MIGRATION', 0, 'CORE_OPERATION_PHASE1_BACKFILL',
        'system_core_operation_phase1_backfill', 'null',
        '{"migration":"core_operation_phase1","status":"complete"}',
        'Core Operation Phase 1 기존 기록 이관 완료', ?
      FROM fms_users u WHERE u.role = 'PLATFORM_ADMIN' AND u.login_id = 'owner' LIMIT 1`)
      .bind(new Date().toISOString()),
  ]);
}

export function userFromRow(row: Record<string, unknown>): AppUser {
  return {
    id: Number(row.id),
    name: String(row.name),
    loginId: String(row.login_id),
    organizationId: Number(row.organization_id),
    organizationName: String(row.organization_name),
    organizationSlug: String(row.organization_slug),
    organizationStatus: String(row.organization_status) as OrganizationStatus,
    organizationTimezone: String(row.organization_timezone),
    companyId: Number(row.company_id),
    companyName: String(row.company_name),
    role: String(row.role) as AppRole,
    isActive: Boolean(row.is_active),
    mustChangePassword: Boolean(row.must_change_password),
  };
}

export async function findUserForLogin(loginId: string) {
  await ensureSimpleDatabase();
  return getSimpleD1().prepare(`SELECT u.*, c.name AS company_name,
      o.name AS organization_name, o.slug AS organization_slug,
      o.status AS organization_status, o.timezone AS organization_timezone
    FROM fms_users u
    JOIN fms_companies c ON c.id = u.company_id AND c.organization_id = u.organization_id
    JOIN fms_organizations o ON o.id = u.organization_id
    WHERE u.login_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL
      AND (u.role = 'PLATFORM_ADMIN' OR (o.status = 'ACTIVE' AND c.status = 'ACTIVE'))`)
    .bind(loginId).first<Record<string, unknown>>();
}

export async function verifyPassword(password: string, salt: string, expectedHash: string) {
  const actual = await hashPassword(password, salt);
  if (actual.length !== expectedHash.length) return false;
  let different = 0;
  for (let i = 0; i < actual.length; i += 1) different |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  return different === 0;
}

export async function createPassword(password: string) {
  const salt = randomHex(16);
  return { salt, hash: await hashPassword(password, salt) };
}

export async function hashSessionToken(token: string) {
  const bytes = new TextEncoder().encode(token);
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: 100_000,
  }, key, 256);
  return toHex(bits);
}

export function randomToken() {
  return randomHex(32);
}

function randomHex(bytes: number) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return [...data].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function fromHex(value: string) {
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function toHex(value: ArrayBuffer) {
  return [...new Uint8Array(value)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
