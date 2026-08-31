import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

function sqlFile(name: string) {
  return readFileSync(new URL(`../drizzle/${name}`, import.meta.url), 'utf8');
}

const migration2 = sqlFile('0002_rich_hellcat.sql');
const migration3 = sqlFile('0003_perpetual_malice.sql');
const migration4 = sqlFile('0004_eminent_shaman.sql');
const migration5 = sqlFile('0005_loud_mentor.sql');
const migration6 = sqlFile('0006_freezing_colossus.sql');
const migration7 = sqlFile('0007_skinny_wendell_vaughn.sql');
const migration8 = sqlFile('0008_green_smasher.sql');
const migration9 = sqlFile('0009_eager_lenny_balinger.sql');
const runtimeSource = readFileSync(new URL('../db/simple-service.ts', import.meta.url), 'utf8');
const allRuntimeTriggers = [...runtimeSource.matchAll(
  /db\.prepare\(`(CREATE TRIGGER IF NOT EXISTS[\s\S]*?)`\),/g,
)].map((match) => match[1]);

function apply(db: DatabaseSync, sql: string) {
  for (const statement of sql.split(/\s*--> statement-breakpoint\s*/)) {
    if (statement.trim()) db.exec(statement);
  }
}

function legacyDatabase(withOrphan = false) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  apply(db, migration2);
  apply(db, migration3);
  apply(db, migration4);
  db.exec(`
    INSERT INTO fms_companies (id, code, name, created_at) VALUES
      (1, 'COMPANY_ENG', '삼정건설이엔지', '2026-08-01T00:00:00.000Z'),
      (2, 'COMPANY_ARCH', '삼정이엔씨건축사사무소', '2026-08-01T00:00:00.000Z'),
      (3, 'COMPANY_ENM', '삼정이엔엠', '2026-08-01T00:00:00.000Z');
    INSERT INTO fms_users
      (id,name,login_id,password_hash,password_salt,company_id,role,is_active,must_change_password,
       created_at,updated_at,deleted_at)
    VALUES
      (1,'관리자','owner','hash','salt',1,'OWNER',1,0,'2026-08-01','2026-08-01',NULL),
      (2,'직원A','staff_a','hash','salt',1,'EMPLOYEE',1,0,'2026-08-01','2026-08-01',NULL),
      (3,'직원B','staff_b','hash','salt',2,'EMPLOYEE',1,0,'2026-08-01','2026-08-01',NULL);
    INSERT INTO daily_statuses
      (id,user_id,status_date,status,site_name,expected_end_time,updated_at)
      VALUES (1,2,'2026-08-31','WORKING',NULL,NULL,'2026-08-31T00:00:00.000Z');
    INSERT INTO daily_status_history
      (id,user_id,status_date,status,site_name,expected_end_time,changed_by_user_id,created_at)
      VALUES (1,2,'2026-08-31','WORKING',NULL,NULL,2,'2026-08-31T00:00:00.000Z');
  `);
  apply(db, migration5);
  if (withOrphan) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`INSERT INTO fms_users
      (id,name,login_id,password_hash,password_salt,company_id,role,is_active,must_change_password,
       created_at,updated_at,deleted_at)
      VALUES (99,'연결불가','orphan','hash','salt',999,'EMPLOYEE',1,0,'2026-08-01','2026-08-01',NULL)`);
    db.exec('PRAGMA foreign_keys = ON');
  }
  return db;
}

function migratedTenantDatabase() {
  const db = legacyDatabase();
  apply(db, migration6);
  apply(db, migration7);
  apply(db, migration8);
  apply(db, migration9);
  for (const trigger of allRuntimeTriggers) db.exec(trigger);
  db.exec(`
    INSERT INTO fms_organizations
      (id,name,slug,status,timezone,created_at,updated_at) VALUES
      (2,'TENANT_A','tenant-a','ACTIVE','Asia/Seoul','2026-08-31','2026-08-31'),
      (3,'TENANT_B','tenant-b','ACTIVE','Asia/Seoul','2026-08-31','2026-08-31');
    INSERT INTO fms_companies
      (id,organization_id,code,name,status,timezone,created_at,updated_at) VALUES
      (10,2,'A1','Company A1','ACTIVE','Asia/Seoul','2026-08-31','2026-08-31'),
      (11,2,'A2','Company A2','ACTIVE','Asia/Seoul','2026-08-31','2026-08-31'),
      (20,3,'B1','Company B1','ACTIVE','Asia/Seoul','2026-08-31','2026-08-31');
    INSERT INTO fms_users
      (id,name,login_id,password_hash,password_salt,organization_id,company_id,role,is_active,
       must_change_password,created_at,updated_at,deleted_at) VALUES
      (10,'Admin A','admin_a','hash','salt',2,10,'ORG_ADMIN',1,0,'2026-08-31','2026-08-31',NULL),
      (11,'Employee A','employee_a','hash','salt',2,10,'EMPLOYEE',1,0,'2026-08-31','2026-08-31',NULL),
      (20,'Admin B','admin_b','hash','salt',3,20,'ORG_ADMIN',1,0,'2026-08-31','2026-08-31',NULL),
      (21,'Employee B','employee_b','hash','salt',3,20,'EMPLOYEE',1,0,'2026-08-31','2026-08-31',NULL);
    INSERT INTO fms_owner_company_access (owner_user_id,organization_id,company_id,created_at) VALUES
      (10,2,10,'2026-08-31'),(10,2,11,'2026-08-31'),(20,3,20,'2026-08-31');
  `);
  return db;
}

function mustFail(action: () => unknown, pattern: RegExp) {
  assert.throws(action, (error: unknown) => {
    assert.match(String(error), pattern);
    return true;
  });
}

test('Commercial Phase 2 migration은 기존 삼정 데이터를 삭제 없이 단일 organization으로 이관한다', () => {
  const db = legacyDatabase();
  const before = Object.fromEntries(['fms_companies', 'fms_users', 'daily_statuses',
    'daily_status_history', 'employee_status_events', 'employee_leaves', 'fms_audit_logs']
    .map((table) => [table, Number(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count)]));
  apply(db, migration6);
  assert.deepEqual({ ...db.prepare('SELECT id,name,slug,status,timezone FROM fms_organizations').get() }, {
    id: 1, name: '삼정', slug: 'samjung', status: 'ACTIVE', timezone: 'Asia/Seoul',
  });
  for (const [table, count] of Object.entries(before)) {
    assert.equal(Number(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count), count
      + (table === 'fms_audit_logs' ? 1 : 0), table);
    assert.equal(Number(db.prepare(`SELECT COUNT(*) AS count FROM ${table}
      WHERE organization_id != 1`).get()?.count), 0, table);
  }
  assert.equal(db.prepare('SELECT role FROM fms_users WHERE id = 1').get()?.role, 'PLATFORM_ADMIN');
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM fms_audit_logs WHERE request_key = 'system_commercial_phase2_migration'").get()?.count, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM fms_tenant_migration_issues').get()?.count, 0);
  db.close();
});

test('연결 불가 legacy row는 삭제하지 않고 migration report에 남긴다', () => {
  const db = legacyDatabase(true);
  apply(db, migration6);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM fms_users WHERE id = 99').get()?.count, 1);
  assert.deepEqual({ ...db.prepare(`SELECT table_name, record_id, issue FROM fms_tenant_migration_issues
    WHERE record_id = 99`).get() }, {
    table_name: 'fms_users', record_id: 99, issue: 'COMPANY_ORGANIZATION_MISMATCH',
  });
  db.close();
});

test('legacy OWNER가 여러 명이면 플랫폼 권한을 자동 부여하지 않고 검토 대상으로 남긴다', () => {
  const db = legacyDatabase();
  db.exec(`INSERT INTO fms_users
    (id,name,login_id,password_hash,password_salt,company_id,role,is_active,must_change_password,
     created_at,updated_at,deleted_at)
    VALUES (4,'추가 관리자','legacy_owner_2','hash','salt',2,'OWNER',1,0,
      '2026-08-01','2026-08-01',NULL)`);
  apply(db, migration6);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM fms_users WHERE role = 'PLATFORM_ADMIN'").get()?.count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM fms_users WHERE role = 'ORG_ADMIN'").get()?.count, 2);
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM fms_tenant_migration_issues
    WHERE issue = 'PLATFORM_ADMIN_SELECTION_REQUIRED'`).get()?.count, 2);
  db.close();
});

test('TENANT_A와 TENANT_B의 company/user/access 조합을 DB 무결성 규칙이 격리한다', () => {
  const db = migratedTenantDatabase();
  mustFail(() => db.exec(`INSERT INTO fms_users
    (name,login_id,password_hash,password_salt,organization_id,company_id,role,is_active,
     must_change_password,created_at,updated_at)
    VALUES ('공격','attack','h','s',2,20,'EMPLOYEE',1,0,'2026','2026')`),
  /USER_COMPANY_ORGANIZATION_MISMATCH/);
  mustFail(() => db.exec(`INSERT INTO fms_owner_company_access
    (owner_user_id,organization_id,company_id,created_at) VALUES (10,2,20,'2026')`),
  /ADMIN_COMPANY_ORGANIZATION_MISMATCH/);
  mustFail(() => db.exec("UPDATE fms_users SET organization_id = 3 WHERE id = 11"),
    /USER_ORGANIZATION_IMMUTABLE/);
  mustFail(() => db.exec("UPDATE fms_companies SET organization_id = 3 WHERE id = 10"),
    /COMPANY_ORGANIZATION_IMMUTABLE/);
  mustFail(() => db.exec("UPDATE fms_users SET role = 'OWNER' WHERE id = 11"), /INVALID_USER_ROLE/);
  mustFail(() => db.exec("UPDATE fms_organizations SET status = 'BROKEN' WHERE id = 2"),
    /INVALID_ORGANIZATION_STATUS/);
  mustFail(() => db.exec('DELETE FROM fms_organizations WHERE id = 2'), /ORGANIZATION_DELETE_FORBIDDEN/);
  mustFail(() => db.exec('DELETE FROM fms_companies WHERE id = 10'), /COMPANY_DELETE_FORBIDDEN/);
  db.close();
});

test('Admin A가 Employee B의 status/leave/audit를 payload ID로 기록할 수 없다', () => {
  const db = migratedTenantDatabase();
  mustFail(() => db.exec(`INSERT INTO employee_status_events
    (organization_id,company_id,employee_id,event_type,status_date,occurred_at,created_at,
     performed_by_user_id,source,note,request_key)
    VALUES (2,10,21,'CLOCK_IN','2026-08-31','2026-08-31T00:00:00Z','2026-08-31T00:00:00Z',
      10,'ADMIN','변조 시도','cross-event')`), /STATUS_EVENT_(TARGET|ORGANIZATION)_MISMATCH/);
  mustFail(() => db.exec(`INSERT INTO employee_leaves
    (organization_id,company_id,employee_id,leave_date,leave_type,source,created_by_user_id,
     created_at,updated_by_user_id,updated_at,memo,request_key)
    VALUES (2,10,21,'2026-09-01','FULL_DAY','ADMIN',10,'2026',10,'2026','변조','cross-leave')`),
  /LEAVE_(TARGET|ORGANIZATION)_MISMATCH/);
  mustFail(() => db.exec(`INSERT INTO fms_audit_logs
    (organization_id,company_id,actor_user_id,target_type,target_id,action,request_key,
     before_json,after_json,reason,created_at)
    VALUES (2,10,20,'EMPLOYEE_ACCOUNT',11,'ATTACK','cross-audit','{}','{}','변조 시도','2026')`),
  /AUDIT_ACTOR_ORGANIZATION_MISMATCH/);

  db.exec(`INSERT INTO employee_status_events
    (organization_id,company_id,employee_id,event_type,status_date,occurred_at,created_at,
     performed_by_user_id,source,note,request_key)
    VALUES (2,10,11,'CLOCK_IN','2026-08-31','2026-08-31T00:00:00Z','2026-08-31T00:00:00Z',
      11,'EMPLOYEE','','a-clock-in')`);
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM employee_status_events
    WHERE organization_id = 2 AND employee_id = 11`).get()?.count, 1);
  assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM employee_status_events
    WHERE organization_id = 2 AND employee_id = 21`).get()?.count, 0);
  db.close();
});

test('tenant-aware source는 클라이언트 organization을 신뢰하지 않고 direct route 권한을 서버에서 검사한다', () => {
  const authorization = readFileSync(new URL('../app/lib/authorization.ts', import.meta.url), 'utf8');
  const operations = readFileSync(new URL('../db/fms-operations.ts', import.meta.url), 'utf8');
  const employeeRoute = readFileSync(new URL('../app/api/owner/employees/route.ts', import.meta.url), 'utf8');
  const platformLayout = readFileSync(new URL('../app/platform/layout.tsx', import.meta.url), 'utf8');
  const ownerLayout = readFileSync(new URL('../app/owner/layout.tsx', import.meta.url), 'utf8');
  const devSeed = readFileSync(new URL('../db/dev-tenant-seed.ts', import.meta.url), 'utf8');
  assert.match(authorization, /requireAuthenticatedUser/);
  assert.match(authorization, /requireEmployee/);
  assert.match(authorization, /requireOrgAdmin/);
  assert.match(authorization, /requirePlatformAdmin/);
  assert.match(authorization, /assertSameOrganization/);
  assert.match(authorization, /canAccessCompany/);
  assert.match(operations, /WHERE u\.organization_id = \?/);
  assert.match(operations, /WHERE e\.organization_id = \?/);
  assert.match(operations, /WHERE l\.organization_id = \?/);
  assert.match(employeeRoute, /auth\.user\.organizationId/);
  assert.match(platformLayout, /requireAppUser\('PLATFORM_ADMIN'\)/);
  assert.match(ownerLayout, /\['ORG_ADMIN', 'PLATFORM_ADMIN'\]/);
  assert.match(devSeed, /NODE_ENV === 'production'/);
  assert.doesNotMatch(runtimeSource, /TEST_ORGANIZATION_A|TEST_ORGANIZATION_B/);
});

test('Phase 2 migration과 runtime에는 destructive schema/data 삭제가 없다', () => {
  assert.doesNotMatch(migration6, /DROP\s+(?:TABLE|COLUMN|INDEX|TRIGGER)|DELETE\s+FROM/i);
  assert.match(migration6, /organization_id` integer NOT NULL DEFAULT 1/);
  assert.match(migration6, /fms_tenant_migration_issues/);
  assert.match(migration6, /idx_employee_status_events_org_employee_date/);
  assert.match(migration6, /idx_employee_leaves_org_company_date/);
  assert.match(migration6, /idx_fms_audit_logs_org_target_created/);
});
