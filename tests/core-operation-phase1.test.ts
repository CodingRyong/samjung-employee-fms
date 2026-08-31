import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { workStatusFromEvent } from '../app/lib/fms-domain.ts';

const migrations = [
  '0005_loud_mentor.sql',
  '0006_freezing_colossus.sql',
  '0007_skinny_wendell_vaughn.sql',
  '0008_green_smasher.sql',
  '0009_eager_lenny_balinger.sql',
].map((name) => readFileSync(new URL(`../drizzle/${name}`, import.meta.url), 'utf8'));
const runtimeSource = readFileSync(new URL('../db/simple-service.ts', import.meta.url), 'utf8');
const runtimeTriggerSql = [...runtimeSource.matchAll(
  /db\.prepare\(`(CREATE TRIGGER IF NOT EXISTS[\s\S]*?)`\),/g,
)].map((match) => match[1]);

function applyMigration(db: DatabaseSync) {
  for (const migration of migrations) {
    for (const statement of migration.split(/\s*--> statement-breakpoint\s*/)) {
      if (statement.trim()) db.exec(statement);
    }
  }
  assert.ok(runtimeTriggerSql.length >= 13);
  for (const statement of runtimeTriggerSql) db.exec(statement);
}

function setupLegacyDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE fms_companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE TABLE fms_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      login_id TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      company_id INTEGER NOT NULL REFERENCES fms_companies(id),
      role TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE TABLE daily_statuses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES fms_users(id),
      status_date TEXT NOT NULL,
      status TEXT NOT NULL,
      site_name TEXT,
      expected_end_time TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, status_date)
    );
    CREATE TABLE daily_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES fms_users(id),
      status TEXT NOT NULL,
      status_date TEXT NOT NULL,
      site_name TEXT,
      expected_end_time TEXT,
      created_at TEXT NOT NULL,
      changed_by_user_id INTEGER NOT NULL REFERENCES fms_users(id)
    );

    INSERT INTO fms_companies (id, code, name, created_at) VALUES
      (1, 'SJE', '삼성건설이엔지', '2026-08-01T00:00:00.000Z'),
      (2, 'SJA', '삼정이엔씨건축사사무소', '2026-08-01T00:00:00.000Z'),
      (3, 'SJM', '삼정이엔엠', '2026-08-01T00:00:00.000Z');
    INSERT INTO fms_users
      (id, name, login_id, password_hash, password_salt, company_id, role, is_active,
       must_change_password, created_at, updated_at, deleted_at)
    VALUES
      (1, '관리자', 'owner', 'hash', 'salt', 1, 'OWNER', 1, 0,
       '2026-08-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z', NULL),
      (2, '직원A', 'staff_a', 'hash', 'salt', 1, 'EMPLOYEE', 1, 0,
       '2026-08-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z', NULL),
      (3, '직원B', 'staff_b', 'hash', 'salt', 2, 'EMPLOYEE', 1, 0,
       '2026-08-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z', NULL),
      (4, '직원C', 'staff_c', 'hash', 'salt', 3, 'EMPLOYEE', 1, 0,
       '2026-08-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z', NULL);

    INSERT INTO daily_status_history
      (id, user_id, status, status_date, site_name, expected_end_time, created_at, changed_by_user_id)
    VALUES
      (10, 2, 'WORK', '2026-08-30', NULL, NULL, '2026-08-30T00:00:00.000Z', 2),
      (11, 2, 'OUTSIDE', '2026-08-30', '강남 현장', '17:00', '2026-08-30T01:00:00.000Z', 2),
      (12, 2, 'WORK', '2026-08-30', NULL, NULL, '2026-08-30T02:00:00.000Z', 2),
      (13, 3, 'LEAVE', '2026-08-31', NULL, NULL, '2026-08-29T03:00:00.000Z', 1);
    INSERT INTO daily_statuses
      (id, user_id, status_date, status, site_name, expected_end_time, updated_at)
    VALUES
      (20, 2, '2026-08-30', 'WORK', NULL, NULL, '2026-08-30T02:00:00.000Z'),
      (21, 3, '2026-08-31', 'LEAVE', NULL, NULL, '2026-08-29T03:00:00.000Z'),
      (22, 4, '2026-08-30', 'OUTSIDE', '수원 현장', '18:00', '2026-08-30T04:00:00.000Z');
  `);
  return db;
}

function insertEvent(
  db: DatabaseSync,
  employeeId: number,
  eventType: string,
  statusDate: string,
  occurredAt: string,
  source: 'EMPLOYEE' | 'ADMIN' = 'EMPLOYEE',
  requestKey = `${source.toLowerCase()}_${employeeId}_${eventType}_${occurredAt.replace(/\W/g, '')}`,
  correctionOf: number | null = null,
) {
  const companyId = Number(db.prepare('SELECT company_id FROM fms_users WHERE id = ?').get(employeeId)?.company_id);
  db.prepare(`INSERT INTO employee_status_events
    (company_id, employee_id, event_type, status_date, occurred_at, created_at,
     performed_by_user_id, source, note, site_name, expected_end_time,
     correction_of_event_id, request_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`)
    .run(companyId, employeeId, eventType, statusDate, occurredAt, occurredAt,
      source === 'ADMIN' ? 1 : employeeId, source, source === 'ADMIN' ? '관리자 정정' : '',
      correctionOf, requestKey);
  return Number(db.prepare('SELECT last_insert_rowid() AS id').get()?.id);
}

function assertSqliteFailure(action: () => unknown, message: RegExp) {
  assert.throws(action, (error: unknown) => {
    assert.match(String(error), message);
    return true;
  });
}

test('Phase 3 컬럼 migration은 기존 이벤트 불변 trigger가 있어도 원본 행을 수정하지 않는다', () => {
  const db = setupLegacyDatabase();
  try {
    for (const migration of migrations.slice(0, 2)) {
      for (const statement of migration.split(/\s*--> statement-breakpoint\s*/)) {
        if (statement.trim()) db.exec(statement);
      }
    }
    const legacyAdminEventId = insertEvent(db, 2, 'CLOCK_IN', '2026-08-28',
      '2026-08-28T00:00:00.000Z', 'ADMIN', 'legacy_admin_immutable1');
    db.exec(`CREATE TRIGGER employee_status_events_no_update
      BEFORE UPDATE ON employee_status_events
      BEGIN SELECT RAISE(ABORT, 'STATUS_EVENTS_IMMUTABLE'); END`);
    for (const migration of migrations.slice(2)) {
      for (const statement of migration.split(/\s*--> statement-breakpoint\s*/)) {
        if (statement.trim()) db.exec(statement);
      }
    }
    const row = db.prepare('SELECT admin_operation FROM employee_status_events WHERE id = ?')
      .get(legacyAdminEventId);
    assert.equal(row?.admin_operation, null);
  } finally {
    db.close();
  }
});

test('0005 migration을 기존 스키마에 적용하고 이력·휴가·권한을 무손실 백필한다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);

    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM daily_status_history').get()?.count, 4);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM daily_statuses').get()?.count, 3);
    assert.equal(db.prepare("SELECT status FROM daily_statuses WHERE id = 20").get()?.status, 'WORKING');
    assert.deepEqual(
      db.prepare(`SELECT event_type FROM employee_status_events
        WHERE employee_id = 2 AND status_date = '2026-08-30' ORDER BY occurred_at`).all()
        .map((row) => row.event_type),
      ['CLOCK_IN', 'OUTSIDE_START', 'OUTSIDE_END'],
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM employee_leaves WHERE legacy_history_id = 13').get()?.count, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM employee_status_events WHERE legacy_status_id = 22').get()?.count, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM fms_owner_company_access WHERE owner_user_id = 1').get()?.count, 3);
    assert.equal(db.prepare('SELECT timezone FROM fms_companies WHERE id = 1').get()?.timezone, 'Asia/Seoul');
  } finally {
    db.close();
  }
});

test('기존 WORK→LEAVE→WORK 기록은 휴가 이력은 보존하되 활성 휴가로 복원하지 않는다', () => {
  const db = setupLegacyDatabase();
  try {
    db.exec(`
      INSERT INTO daily_status_history
        (id, user_id, status, status_date, site_name, expected_end_time, created_at, changed_by_user_id)
      VALUES
        (30, 2, 'WORK', '2026-08-29', NULL, NULL, '2026-08-29T00:00:00.000Z', 2),
        (31, 2, 'LEAVE', '2026-08-29', NULL, NULL, '2026-08-29T01:00:00.000Z', 1),
        (32, 2, 'WORK', '2026-08-29', NULL, NULL, '2026-08-29T02:00:00.000Z', 2);
      INSERT INTO daily_statuses
        (id, user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES
        (30, 2, '2026-08-29', 'WORK', NULL, NULL, '2026-08-29T02:00:00.000Z');
    `);

    applyMigration(db);

    const leave = db.prepare(`SELECT cancelled_at, cancellation_reason
      FROM employee_leaves WHERE legacy_history_id = 31`).get() as
      { cancelled_at: string | null; cancellation_reason: string | null } | undefined;
    assert.ok(leave);
    assert.equal(leave.cancelled_at, '2026-08-29T02:00:00.000Z');
    assert.equal(leave.cancellation_reason, '기존 기록에서 이후 비휴가 상태 확인');
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM employee_leaves
      WHERE employee_id = 2 AND leave_date = '2026-08-29' AND cancelled_at IS NULL`).get()?.count, 0);
    assert.equal(db.prepare(`SELECT event_type FROM employee_status_events
      WHERE employee_id = 2 AND status_date = '2026-08-29'
      ORDER BY occurred_at DESC, id DESC LIMIT 1`).get()?.event_type, 'CLOCK_IN');
  } finally {
    db.close();
  }
});

test('이벤트 없는 다음 날은 전날 상태를 승계하지 않고 미등록이다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    const latest = db.prepare(`SELECT event_type FROM employee_status_events
      WHERE employee_id = 2 AND status_date = '2026-08-31'
      ORDER BY occurred_at DESC, id DESC LIMIT 1`).get() as { event_type: string } | undefined;
    const latestEventType = latest?.event_type;
    assert.equal(latest, undefined);
    assert.equal(workStatusFromEvent(latestEventType), 'UNREGISTERED');
  } finally {
    db.close();
  }
});

test('정상 근무 순서와 외근 중 바로 퇴근를 DB 전환 트리거가 허용한다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    insertEvent(db, 2, 'CLOCK_IN', '2026-09-01', '2026-09-01T00:00:00.000Z');
    insertEvent(db, 2, 'OUTSIDE_START', '2026-09-01', '2026-09-01T01:00:00.000Z');
    insertEvent(db, 2, 'OUTSIDE_END', '2026-09-01', '2026-09-01T02:00:00.000Z');
    insertEvent(db, 2, 'CLOCK_OUT', '2026-09-01', '2026-09-01T03:00:00.000Z');
    assert.equal(db.prepare(`SELECT event_type FROM employee_status_events
      WHERE employee_id = 2 AND status_date = '2026-09-01'
      ORDER BY occurred_at DESC, id DESC LIMIT 1`).get()?.event_type, 'CLOCK_OUT');

    insertEvent(db, 4, 'CLOCK_IN', '2026-09-01', '2026-09-01T00:00:00.000Z');
    insertEvent(db, 4, 'OUTSIDE_START', '2026-09-01', '2026-09-01T01:00:00.000Z');
    insertEvent(db, 4, 'CLOCK_OUT', '2026-09-01', '2026-09-01T02:00:00.000Z');
    assert.equal(db.prepare(`SELECT event_type FROM employee_status_events
      WHERE employee_id = 4 AND status_date = '2026-09-01'
      ORDER BY occurred_at DESC, id DESC LIMIT 1`).get()?.event_type, 'CLOCK_OUT');
  } finally {
    db.close();
  }
});

test('연속 출근은 한 건만 남고 트리거에서 거부된다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    insertEvent(db, 2, 'CLOCK_IN', '2026-09-02', '2026-09-02T00:00:00.000Z', 'EMPLOYEE', 'clock_in_request_0001');
    assertSqliteFailure(
      () => insertEvent(db, 2, 'CLOCK_IN', '2026-09-02', '2026-09-02T00:00:01.000Z', 'EMPLOYEE', 'clock_in_request_0002'),
      /INVALID_STATUS_TRANSITION/,
    );
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM employee_status_events
      WHERE employee_id = 2 AND status_date = '2026-09-02'`).get()?.count, 1);
  } finally {
    db.close();
  }
});

test('휴가일 출근과 근무 이벤트 후 휴가 등록을 양방향으로 차단한다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    db.prepare(`INSERT INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
       created_at, updated_by_user_id, updated_at, memo, request_key)
      VALUES (1, 2, '2026-09-03', 'FULL_DAY', 'EMPLOYEE', 2,
       '2026-09-01T00:00:00.000Z', 2, '2026-09-01T00:00:00.000Z', '', 'leave_request_0000001')`).run();
    assertSqliteFailure(
      () => insertEvent(db, 2, 'CLOCK_IN', '2026-09-03', '2026-09-03T00:00:00.000Z'),
      /EMPLOYEE_ON_LEAVE/,
    );

    insertEvent(db, 4, 'CLOCK_IN', '2026-09-03', '2026-09-03T00:00:00.000Z');
    assertSqliteFailure(() => db.prepare(`INSERT INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
       created_at, updated_by_user_id, updated_at, memo, request_key)
      VALUES (3, 4, '2026-09-03', 'FULL_DAY', 'EMPLOYEE', 4,
       '2026-09-03T01:00:00.000Z', 4, '2026-09-03T01:00:00.000Z', '', 'leave_request_0000002')`).run(),
    /LEAVE_AFTER_STATUS_EVENT/);
  } finally {
    db.close();
  }
});

test('직원 이벤트는 회사·대상·실행자·허용 이벤트를 DB에서 검증한다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    assertSqliteFailure(() => db.prepare(`INSERT INTO employee_status_events
      (company_id, employee_id, event_type, status_date, occurred_at, created_at,
       performed_by_user_id, source, note, request_key)
      VALUES (2, 2, 'CLOCK_IN', '2026-09-06', '2026-09-06T00:00:00.000Z',
       '2026-09-06T00:00:00.000Z', 2, 'EMPLOYEE', '', 'target_mismatch_0001')`).run(),
    /STATUS_EVENT_TARGET_MISMATCH/);

    assertSqliteFailure(() => db.prepare(`INSERT INTO employee_status_events
      (company_id, employee_id, event_type, status_date, occurred_at, created_at,
       performed_by_user_id, source, note, request_key)
      VALUES (1, 2, 'CLOCK_IN', '2026-09-06', '2026-09-06T00:00:00.000Z',
       '2026-09-06T00:00:00.000Z', 1, 'EMPLOYEE', '', 'actor_mismatch_0001')`).run(),
    /EMPLOYEE_EVENT_IDENTITY_MISMATCH/);

    assertSqliteFailure(
      () => insertEvent(db, 2, 'STATUS_RESET', '2026-09-06', '2026-09-06T00:00:00.000Z', 'EMPLOYEE', 'status_reset_000001'),
      /EMPLOYEE_EVENT_IDENTITY_MISMATCH/,
    );
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM employee_status_events
      WHERE status_date = '2026-09-06'`).get()?.count, 0);
  } finally {
    db.close();
  }
});

test('휴가는 회사·대상·생성자를 검증하고 식별 필드를 변조할 수 없다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    assertSqliteFailure(() => db.prepare(`INSERT INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
       created_at, updated_by_user_id, updated_at, memo, request_key)
      VALUES (2, 2, '2026-09-07', 'FULL_DAY', 'EMPLOYEE', 2,
       '2026-09-01T00:00:00.000Z', 2, '2026-09-01T00:00:00.000Z', '', 'leave_target_bad_0001')`).run(),
    /LEAVE_TARGET_MISMATCH/);

    assertSqliteFailure(() => db.prepare(`INSERT INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
       created_at, updated_by_user_id, updated_at, memo, request_key)
      VALUES (1, 2, '2026-09-07', 'FULL_DAY', 'EMPLOYEE', 1,
       '2026-09-01T00:00:00.000Z', 1, '2026-09-01T00:00:00.000Z', '', 'leave_actor_bad_0001')`).run(),
    /EMPLOYEE_LEAVE_IDENTITY_MISMATCH/);

    db.prepare(`INSERT INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
       created_at, updated_by_user_id, updated_at, memo, request_key)
      VALUES (1, 2, '2026-09-07', 'FULL_DAY', 'ADMIN', 1,
       '2026-09-01T00:00:00.000Z', 1, '2026-09-01T00:00:00.000Z', '관리자 등록', 'leave_admin_good_0001')`).run();
    const leaveId = Number(db.prepare('SELECT last_insert_rowid() AS id').get()?.id);
    assertSqliteFailure(() => db.prepare('UPDATE employee_leaves SET employee_id = 4 WHERE id = ?').run(leaveId),
      /LEAVE_IDENTITY_IMMUTABLE/);
    assertSqliteFailure(() => db.prepare('UPDATE employee_leaves SET request_key = ? WHERE id = ?')
      .run('leave_changed_key_0001', leaveId), /LEAVE_IDENTITY_IMMUTABLE/);
    db.prepare(`UPDATE employee_leaves SET cancelled_at = ?, cancelled_by_user_id = ?,
      cancellation_reason = ?, updated_by_user_id = ?, updated_at = ? WHERE id = ?`)
      .run('2026-09-02T00:00:00.000Z', 1, '휴가 취소', 1, '2026-09-02T00:00:00.000Z', leaveId);
    assertSqliteFailure(() => db.prepare('UPDATE employee_leaves SET memo = ? WHERE id = ?')
      .run('취소 후 변조', leaveId), /LEAVE_CANCEL_IMMUTABLE/);
    assertSqliteFailure(() => db.prepare('DELETE FROM employee_leaves WHERE id = ?').run(leaveId),
      /LEAVE_DELETE_FORBIDDEN/);
  } finally {
    db.close();
  }
});

test('감사 기록은 2~300자의 비어 있지 않은 사유만 저장한다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    const insert = db.prepare(`INSERT INTO fms_audit_logs
      (company_id, actor_user_id, target_type, target_id, action, request_key,
       before_json, after_json, reason, created_at)
      VALUES (1, 1, 'EMPLOYEE_STATUS', 2, 'EMPLOYEE_STATUS_CORRECT', ?, '{}', '{}', ?,
       '2026-09-08T00:00:00.000Z')`);
    assertSqliteFailure(() => insert.run('audit_reason_bad_0001', ' '), /CHECK constraint failed/);
    assertSqliteFailure(() => insert.run('audit_reason_bad_0002', 'a'), /CHECK constraint failed/);
    assert.doesNotThrow(() => insert.run('audit_reason_good_0001', '출근 시각 정정'));
  } finally {
    db.close();
  }
});

test('관리자 휴가 정정은 최신 이벤트와 휴가 버전이 바뀌면 원자적으로 거부된다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    const insertAudit = db.prepare(`INSERT INTO fms_audit_logs
      (company_id, actor_user_id, target_type, target_id, action, request_key,
       before_json, after_json, reason, created_at)
      VALUES (1, 1, 'EMPLOYEE_LEAVE', 2, ?, ?, ?, ?, '휴가 정정 사유', ?)`);

    const staleNoEvent = JSON.stringify({
      status: 'UNREGISTERED', statusDate: '2026-09-10', eventId: null,
      leaveId: null, leaveUpdatedAt: null,
    });
    insertEvent(db, 2, 'CLOCK_IN', '2026-09-10', '2026-09-10T00:00:00.000Z');
    assertSqliteFailure(() => insertAudit.run(
      'LEAVE_REGISTER', 'stale_leave_event_0001', staleNoEvent,
      '{"status":"LEAVE"}', '2026-09-10T00:01:00.000Z',
    ), /STALE_LEAVE_CORRECTION/);

    db.prepare(`INSERT INTO employee_leaves
      (company_id, employee_id, leave_date, leave_type, source, created_by_user_id,
       created_at, updated_by_user_id, updated_at, memo, request_key)
      VALUES (1, 2, '2026-09-11', 'FULL_DAY', 'ADMIN', 1,
       '2026-09-01T00:00:00.000Z', 1, '2026-09-01T00:00:00.000Z',
       '최초 메모', 'leave_concurrency_0001')`).run();
    const leaveId = Number(db.prepare('SELECT last_insert_rowid() AS id').get()?.id);
    db.prepare(`UPDATE employee_leaves SET memo = ?, updated_at = ?, updated_by_user_id = ? WHERE id = ?`)
      .run('다른 탭 수정', '2026-09-01T01:00:00.000Z', 1, leaveId);

    const staleLeave = JSON.stringify({
      status: 'LEAVE', statusDate: '2026-09-11', eventId: null,
      leaveId, leaveUpdatedAt: '2026-09-01T00:00:00.000Z',
    });
    assertSqliteFailure(() => insertAudit.run(
      'LEAVE_UPDATE', 'stale_leave_version_0001', staleLeave,
      '{"status":"LEAVE"}', '2026-09-01T01:01:00.000Z',
    ), /STALE_LEAVE_CORRECTION/);

    const currentLeave = JSON.stringify({
      status: 'LEAVE', statusDate: '2026-09-11', eventId: null,
      leaveId, leaveUpdatedAt: '2026-09-01T01:00:00.000Z',
    });
    assert.doesNotThrow(() => insertAudit.run(
      'LEAVE_UPDATE', 'current_leave_version_0001', currentLeave,
      '{"status":"LEAVE"}', '2026-09-01T01:02:00.000Z',
    ));
  } finally {
    db.close();
  }
});

test('상태 이벤트와 감사 기록은 update/delete할 수 없다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    const eventId = insertEvent(db, 2, 'CLOCK_IN', '2026-09-04', '2026-09-04T00:00:00.000Z');
    assertSqliteFailure(() => db.prepare('UPDATE employee_status_events SET note = ? WHERE id = ?').run('변조', eventId),
      /STATUS_EVENTS_IMMUTABLE/);
    assertSqliteFailure(() => db.prepare('DELETE FROM employee_status_events WHERE id = ?').run(eventId),
      /STATUS_EVENTS_IMMUTABLE/);

    db.prepare(`INSERT INTO fms_audit_logs
      (company_id, actor_user_id, target_type, target_id, action, request_key,
       before_json, after_json, reason, created_at)
      VALUES (1, 1, 'EMPLOYEE_STATUS', 2, 'EMPLOYEE_STATUS_CORRECT',
       'audit_request_000001', '{}', '{}', '정정 사유', '2026-09-04T01:00:00.000Z')`).run();
    const auditId = Number(db.prepare('SELECT last_insert_rowid() AS id').get()?.id);
    assertSqliteFailure(() => db.prepare('UPDATE fms_audit_logs SET reason = ? WHERE id = ?').run('변조', auditId),
      /AUDIT_LOGS_IMMUTABLE/);
    assertSqliteFailure(() => db.prepare('DELETE FROM fms_audit_logs WHERE id = ?').run(auditId),
      /AUDIT_LOGS_IMMUTABLE/);
  } finally {
    db.close();
  }
});

test('관리자 정정은 전환 제약과 무관하게 추가되며 원본·정정·사유 감사기록이 모두 보존된다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    const originalId = insertEvent(db, 2, 'CLOCK_IN', '2026-09-05', '2026-09-05T00:00:00.000Z');
    const correctionId = insertEvent(db, 2, 'CLOCK_IN', '2026-09-05', '2026-09-05T01:00:00.000Z',
      'ADMIN', 'admin_correction_0001', originalId);
    db.prepare(`INSERT INTO fms_audit_logs
      (company_id, actor_user_id, target_type, target_id, action, request_key,
       before_json, after_json, reason, created_at)
      VALUES (1, 1, 'EMPLOYEE_STATUS', 2, 'EMPLOYEE_STATUS_CORRECT',
       'admin_correction_audit_0001', '{"status":"WORKING"}', '{"status":"WORKING"}',
       '출근 시각 정정', '2026-09-05T01:00:00.000Z')`).run();

    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM employee_status_events WHERE id IN (?, ?)')
      .get(originalId, correctionId)?.count, 2);
    assert.deepEqual({ ...db.prepare('SELECT source, correction_of_event_id, note FROM employee_status_events WHERE id = ?')
      .get(correctionId) }, { source: 'ADMIN', correction_of_event_id: originalId, note: '관리자 정정' });
    assert.deepEqual({ ...db.prepare("SELECT reason, before_json, after_json FROM fms_audit_logs WHERE request_key = 'admin_correction_audit_0001'").get() }, {
      reason: '출근 시각 정정', before_json: '{"status":"WORKING"}', after_json: '{"status":"WORKING"}',
    });
  } finally {
    db.close();
  }
});

test('관리자 정정 기준 이벤트가 오래되면 동시 변경을 덮어쓰지 않는다', () => {
  const db = setupLegacyDatabase();
  try {
    applyMigration(db);
    const clockInId = insertEvent(db, 2, 'CLOCK_IN', '2026-09-09', '2026-09-09T00:00:00.000Z');
    insertEvent(db, 2, 'OUTSIDE_START', '2026-09-09', '2026-09-09T01:00:00.000Z');
    assertSqliteFailure(
      () => insertEvent(db, 2, 'CLOCK_OUT', '2026-09-09', '2026-09-09T02:00:00.000Z',
        'ADMIN', 'stale_admin_correction_0001', clockInId),
      /STALE_ADMIN_CORRECTION/,
    );
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM employee_status_events
      WHERE employee_id = 2 AND status_date = '2026-09-09'`).get()?.count, 2);
  } finally {
    db.close();
  }
});
