import { env } from 'cloudflare:workers';
import { validateNewPassword } from '@/app/lib/password-policy';

export type { DailyStatusCode } from '@/app/lib/fms-domain';
export type AppRole = 'EMPLOYEE' | 'OWNER';

export type AppUser = {
  id: number;
  name: string;
  loginId: string;
  companyId: number;
  companyName: string;
  role: AppRole;
  isActive: boolean;
  mustChangePassword: boolean;
};

const companies = [
  [1, 'COMPANY_ENG', '삼정건설이엔지'],
  [2, 'COMPANY_ARCH', '삼정이엔씨건축사사무소'],
  [3, 'COMPANY_ENM', '삼정이엔엠'],
] as const;

let initializationPromise: Promise<void> | null = null;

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

async function initializeSimpleDatabase() {
  const db = getSimpleD1();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_companies (
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE,
      timezone TEXT NOT NULL DEFAULT 'Asia/Seoul', created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, login_id TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, company_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'EMPLOYEE', is_active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0, deleted_at TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      FOREIGN KEY(company_id) REFERENCES fms_companies(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS daily_statuses (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, status_date TEXT NOT NULL,
      status TEXT NOT NULL, site_name TEXT, expected_end_time TEXT, updated_at TEXT NOT NULL,
      UNIQUE(user_id, status_date), FOREIGN KEY(user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS daily_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, status_date TEXT NOT NULL,
      status TEXT NOT NULL, site_name TEXT, expected_end_time TEXT, changed_by_user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES fms_users(id),
      FOREIGN KEY(changed_by_user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_owner_company_access (
      owner_user_id INTEGER NOT NULL, company_id INTEGER NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(owner_user_id, company_id), FOREIGN KEY(owner_user_id) REFERENCES fms_users(id),
      FOREIGN KEY(company_id) REFERENCES fms_companies(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS employee_status_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, employee_id INTEGER NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('CLOCK_IN','OUTSIDE_START','OUTSIDE_END','CLOCK_OUT','STATUS_RESET')),
      status_date TEXT NOT NULL, occurred_at TEXT NOT NULL, created_at TEXT NOT NULL,
      performed_by_user_id INTEGER NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('EMPLOYEE','ADMIN','MIGRATION')), note TEXT NOT NULL DEFAULT '',
      site_name TEXT, expected_end_time TEXT, correction_of_event_id INTEGER, request_key TEXT NOT NULL UNIQUE,
      legacy_history_id INTEGER UNIQUE, legacy_status_id INTEGER UNIQUE,
      FOREIGN KEY(company_id) REFERENCES fms_companies(id), FOREIGN KEY(employee_id) REFERENCES fms_users(id),
      FOREIGN KEY(performed_by_user_id) REFERENCES fms_users(id),
      FOREIGN KEY(correction_of_event_id) REFERENCES employee_status_events(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS employee_leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, employee_id INTEGER NOT NULL,
      leave_date TEXT NOT NULL, leave_type TEXT NOT NULL DEFAULT 'FULL_DAY'
        CHECK(leave_type IN ('FULL_DAY','AM_HALF','PM_HALF')),
      source TEXT NOT NULL CHECK(source IN ('EMPLOYEE','ADMIN','MIGRATION')),
      created_by_user_id INTEGER NOT NULL, created_at TEXT NOT NULL, updated_by_user_id INTEGER,
      updated_at TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '', cancelled_by_user_id INTEGER,
      cancelled_at TEXT, cancellation_reason TEXT,
      request_key TEXT NOT NULL UNIQUE, legacy_history_id INTEGER UNIQUE, legacy_status_id INTEGER UNIQUE,
      FOREIGN KEY(company_id) REFERENCES fms_companies(id), FOREIGN KEY(employee_id) REFERENCES fms_users(id),
      FOREIGN KEY(created_by_user_id) REFERENCES fms_users(id), FOREIGN KEY(updated_by_user_id) REFERENCES fms_users(id),
      FOREIGN KEY(cancelled_by_user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, actor_user_id INTEGER NOT NULL,
      target_type TEXT NOT NULL, target_id INTEGER NOT NULL, action TEXT NOT NULL, request_key TEXT NOT NULL UNIQUE,
      before_json TEXT NOT NULL, after_json TEXT NOT NULL,
      reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 2 AND 300), created_at TEXT NOT NULL,
      FOREIGN KEY(company_id) REFERENCES fms_companies(id), FOREIGN KEY(actor_user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES fms_users(id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_login_failures (
      id INTEGER PRIMARY KEY AUTOINCREMENT, key_hash TEXT NOT NULL, failed_at INTEGER NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_users_company_active ON fms_users(company_id, is_active)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_statuses_date_status ON daily_statuses(status_date, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_status_history_user_created ON daily_status_history(user_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_owner_company_access_company ON fms_owner_company_access(company_id, owner_user_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_status_events_employee_date ON employee_status_events(employee_id, status_date, occurred_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_status_events_company_date ON employee_status_events(company_id, status_date, event_type)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_leaves_company_date ON employee_leaves(company_id, leave_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employee_leaves_employee_date ON employee_leaves(employee_id, leave_date)'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_leaves_active_day ON employee_leaves(employee_id, leave_date) WHERE cancelled_at IS NULL'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_actor_created ON fms_audit_logs(actor_user_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_target_created ON fms_audit_logs(target_type, target_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_audit_logs_action_created ON fms_audit_logs(action, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_sessions_user ON fms_sessions(user_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_login_failures_key_time ON fms_login_failures(key_hash, failed_at)'),
  ]);

  await db.batch([
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_target
      BEFORE INSERT ON employee_status_events
      BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_users u WHERE u.id = NEW.employee_id
            AND u.company_id = NEW.company_id AND u.role = 'EMPLOYEE'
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
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_admin_basis
      BEFORE INSERT ON employee_status_events WHEN NEW.source = 'ADMIN'
      BEGIN
        SELECT CASE WHEN NEW.correction_of_event_id IS NOT (
          SELECT e.id FROM employee_status_events e
          WHERE e.employee_id = NEW.employee_id AND e.status_date = NEW.status_date
          ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1
        ) THEN RAISE(ABORT, 'STALE_ADMIN_CORRECTION') END;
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
    db.prepare(`CREATE TRIGGER IF NOT EXISTS employee_leaves_validate_target
      BEFORE INSERT ON employee_leaves
      BEGIN
        SELECT CASE WHEN NOT EXISTS (
          SELECT 1 FROM fms_users u WHERE u.id = NEW.employee_id
            AND u.company_id = NEW.company_id AND u.role = 'EMPLOYEE'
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
    db.prepare(`CREATE TRIGGER IF NOT EXISTS fms_audit_logs_validate_leave_basis
      BEFORE INSERT ON fms_audit_logs
      WHEN NEW.action IN ('LEAVE_REGISTER','LEAVE_UPDATE','LEAVE_CANCEL')
      BEGIN
        SELECT CASE WHEN COALESCE(CAST(json_extract(NEW.before_json, '$.eventId') AS INTEGER), -1)
          != COALESCE((
            SELECT e.id FROM employee_status_events e
            WHERE e.employee_id = NEW.target_id
              AND e.status_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
            ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1
          ), -1)
          THEN RAISE(ABORT, 'STALE_LEAVE_CORRECTION') END;
        SELECT CASE WHEN
          COALESCE(CAST(json_extract(NEW.before_json, '$.leaveId') AS INTEGER), -1)
            != COALESCE((
              SELECT l.id FROM employee_leaves l
              WHERE l.employee_id = NEW.target_id
                AND l.leave_date = CAST(json_extract(NEW.before_json, '$.statusDate') AS TEXT)
                AND l.leave_type = 'FULL_DAY' AND l.cancelled_at IS NULL
              ORDER BY l.id DESC LIMIT 1
            ), -1)
          OR COALESCE(CAST(json_extract(NEW.before_json, '$.leaveUpdatedAt') AS TEXT), '')
            != COALESCE((
              SELECT l.updated_at FROM employee_leaves l
              WHERE l.employee_id = NEW.target_id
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
  ]);

  const userColumns = await db.prepare('PRAGMA table_info(fms_users)').all<{ name: string }>();
  if (!userColumns.results.some((column) => column.name === 'deleted_at')) {
    await db.prepare('ALTER TABLE fms_users ADD COLUMN deleted_at TEXT').run();
  }
  if (!userColumns.results.some((column) => column.name === 'must_change_password')) {
    await db.batch([
      db.prepare('ALTER TABLE fms_users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0'),
      db.prepare("UPDATE fms_users SET must_change_password = 1 WHERE role = 'EMPLOYEE' AND deleted_at IS NULL"),
    ]);
  }

  const companyColumns = await db.prepare('PRAGMA table_info(fms_companies)').all<{ name: string }>();
  if (!companyColumns.results.some((column) => column.name === 'timezone')) {
    await db.prepare("ALTER TABLE fms_companies ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Seoul'").run();
  }

  const leaveColumns = await db.prepare('PRAGMA table_info(employee_leaves)').all<{ name: string }>();
  if (!leaveColumns.results.some((column) => column.name === 'cancelled_by_user_id')) {
    await db.prepare('ALTER TABLE employee_leaves ADD COLUMN cancelled_by_user_id INTEGER REFERENCES fms_users(id)').run();
  }

  const now = new Date().toISOString();
  await db.batch(companies.map(([id, code, name]) =>
    db.prepare('INSERT OR IGNORE INTO fms_companies (id, code, name, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, code, name, now),
  ));

  const existingOwner = await db.prepare("SELECT id FROM fms_users WHERE role = 'OWNER' OR login_id = 'owner' LIMIT 1").first();
  if (!existingOwner) {
    const ownerPassword = env.FMS_OWNER_PASSWORD ?? '';
    const passwordIssue = validateNewPassword(ownerPassword, 'owner');
    if (passwordIssue) {
      throw new Error(`FMS_OWNER_PASSWORD configuration error: ${passwordIssue}`);
    }
    const { salt, hash } = await createPassword(ownerPassword);
    await db.prepare(`INSERT INTO fms_users
      (id, name, login_id, password_hash, password_salt, company_id, role, is_active, must_change_password, created_at, updated_at)
      VALUES (1, '사장님', 'owner', ?, ?, 1, 'OWNER', 1, 0, ?, ?)`)
      .bind(hash, salt, now, now).run();
  }

  await db.prepare(`INSERT OR IGNORE INTO fms_owner_company_access (owner_user_id, company_id, created_at)
    SELECT u.id, c.id, ? FROM fms_users u CROSS JOIN fms_companies c
    WHERE u.role = 'OWNER' AND u.login_id = 'owner' AND u.deleted_at IS NULL`).bind(now).run();

  await backfillOperationData(db);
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
      (company_id, actor_user_id, target_type, target_id, action, request_key,
        before_json, after_json, reason, created_at)
      SELECT NULL, u.id, 'SYSTEM_MIGRATION', 0, 'CORE_OPERATION_PHASE1_BACKFILL',
        'system_core_operation_phase1_backfill', 'null',
        '{"migration":"core_operation_phase1","status":"complete"}',
        'Core Operation Phase 1 기존 기록 이관 완료', ?
      FROM fms_users u WHERE u.role = 'OWNER' AND u.login_id = 'owner' LIMIT 1`)
      .bind(new Date().toISOString()),
  ]);
}

export function userFromRow(row: Record<string, unknown>): AppUser {
  return {
    id: Number(row.id),
    name: String(row.name),
    loginId: String(row.login_id),
    companyId: Number(row.company_id),
    companyName: String(row.company_name),
    role: String(row.role) as AppRole,
    isActive: Boolean(row.is_active),
    mustChangePassword: Boolean(row.must_change_password),
  };
}

export async function findUserForLogin(loginId: string) {
  await ensureSimpleDatabase();
  return getSimpleD1().prepare(`SELECT u.*, c.name AS company_name FROM fms_users u
    JOIN fms_companies c ON c.id = u.company_id
    WHERE u.login_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`)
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
