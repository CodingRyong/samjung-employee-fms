import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { APP_VERSION } from '../app/lib/app-version.ts';
import { connectionAwareMessage, isAuthenticatedAppPath, OFFLINE_ERROR_MESSAGE } from '../app/lib/network-ux.ts';
import {
  configuredProductionHosts,
  PRODUCTION_CONTENT_SECURITY_POLICY,
  requestHostAllowed,
} from '../app/lib/production-security.ts';

const root = new URL('../', import.meta.url);
const text = (path: string) => readFileSync(new URL(path, root), 'utf8');

function apply(db: DatabaseSync, sql: string) {
  for (const statement of sql.split(/\s*--> statement-breakpoint\s*/)) {
    if (statement.trim()) db.exec(statement);
  }
}

function pngSize(path: string) {
  const data = readFileSync(new URL(path, root));
  assert.equal(data.subarray(1, 4).toString(), 'PNG');
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

test('Internal Production 버전과 canonical HTTPS host 정책이 고정된다', () => {
  assert.equal(APP_VERSION, 'v0.9.0-internal');
  assert.equal(requestHostAllowed('https://samjung-operations-fms.sanjung6114.chatgpt.site/owner', '', true), true);
  assert.equal(requestHostAllowed('http://samjung-operations-fms.sanjung6114.chatgpt.site/owner', '', true), false);
  assert.equal(requestHostAllowed('https://evil.example/owner', '', true), false);
  assert.equal(requestHostAllowed('http://127.0.0.1:3000', '', false), true);
  assert.equal(configuredProductionHosts('fms.example.com, BAD HOST').has('fms.example.com'), true);
  assert.match(PRODUCTION_CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/);
  assert.match(PRODUCTION_CONTENT_SECURITY_POLICY, /object-src 'none'/);
});

test('PWA manifest와 icon은 설치 가능한 내부 업무 앱 구성을 사용한다', () => {
  const manifest = JSON.parse(text('public/manifest.webmanifest')) as Record<string, unknown>;
  assert.equal(manifest.name, '삼정 FMS');
  assert.equal(manifest.short_name, 'FMS');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.deepEqual(pngSize('public/icons/fms-192.png'), { width: 192, height: 192 });
  assert.deepEqual(pngSize('public/icons/fms-512.png'), { width: 512, height: 512 });
  assert.deepEqual(pngSize('public/icons/apple-touch-icon.png'), { width: 180, height: 180 });
});

test('service worker는 API와 변경 요청을 캐시하거나 재전송하지 않는다', () => {
  const worker = text('public/sw.js');
  assert.match(worker, /request\.method !== 'GET'/);
  assert.match(worker, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(worker, /request\.mode === 'navigate'/);
  assert.match(worker, /\/_next\/static\//);
  assert.match(worker, /SKIP_WAITING/);
  assert.doesNotMatch(worker, /BackgroundSync|sync\.register|indexedDB|\/api\/today.*cache/i);
  const installBlock = worker.slice(worker.indexOf("addEventListener('install'"), worker.indexOf("addEventListener('activate'"));
  assert.doesNotMatch(installBlock, /skipWaiting/);
  assert.doesNotMatch(worker, /PRECACHE_URLS[\s\S]*['"]\/today['"]|PRECACHE_URLS[\s\S]*['"]\/owner['"]/);
  assert.match(worker, /const OFFLINE_URL = '\/offline'/);
  assert.equal(existsSync(new URL('public/offline.html', root)), true);
  assert.match(text('public/_headers'), /\/offline\n/);
});

test('설치 안내는 인증 후 경로에만 나타나며 오프라인 문구는 명확하다', () => {
  assert.equal(isAuthenticatedAppPath('/today'), true);
  assert.equal(isAuthenticatedAppPath('/owner/employees'), true);
  assert.equal(isAuthenticatedAppPath('/platform'), true);
  assert.equal(isAuthenticatedAppPath('/'), false);
  assert.equal(isAuthenticatedAppPath('/change-password'), false);
  assert.equal(isAuthenticatedAppPath('/ownership'), false);
  assert.equal(connectionAwareMessage(false, '실패'), OFFLINE_ERROR_MESSAGE);
  assert.equal(connectionAwareMessage(true, '실패'), '실패');
  assert.match(text('app/layout.tsx'), /manifest\.webmanifest/);
  assert.match(text('app/layout.tsx'), /PwaManager/);
  assert.match(text('public/_headers'), /\/sw\.js[\s\S]*no-cache, no-store[\s\S]*Service-Worker-Allowed: \//);
  assert.match(text('app/error.tsx'), /reset/);
  assert.match(text('app/global-error.tsx'), /reset/);
  assert.doesNotMatch(text('app/error.tsx'), /error\.(?:message|stack)/);
  assert.doesNotMatch(text('app/global-error.tsx'), /error\.(?:message|stack)/);
});

test('Phase 4A migration은 추가형이고 readiness/rate/session index를 만든다', () => {
  const migration = text('drizzle/0010_tiresome_blue_marvel.sql');
  assert.doesNotMatch(migration, /\bDROP\s+(?:TABLE|COLUMN|INDEX|TRIGGER)\b|\bDELETE\s+FROM\b/i);
  assert.match(migration, /CREATE TABLE `fms_request_limits`/);
  assert.match(migration, /CREATE TABLE `fms_system_state`/);
  assert.match(migration, /idx_fms_sessions_expires/);
  assert.match(migration, /idx_fms_login_failures_failed_at/);
  assert.match(migration, /VALUES \(1,10,0,'MIGRATING'/);
  const runtime = text('db/simple-service.ts');
  assert.match(runtime, /throw new Error\('PRODUCTION_DATABASE_MIGRATION_REQUIRED'\)/);
  assert.match(runtime, /readiness\.installedTriggerCount === EXPECTED_INTEGRITY_TRIGGERS\.length/);
  assert.match(runtime, /env\.FMS_APP_ENVIRONMENT !== 'local-production'/);
  const loginThrottle = text('db/login-throttle.ts');
  assert.match(loginThrottle, /hashSessionToken\(`login:\$\{normalizedLoginId\}`\)/);
  assert.match(loginThrottle, /hashSessionToken\(`login-address:\$\{normalizedLoginId\}:\$\{address\}`\)/);
  assert.doesNotMatch(loginThrottle, /cloudflare-address-unavailable/);
  assert.match(loginThrottle, /\(counts\.get\(key\) \?\? 0\) > limit/);
  const session = text('app/lib/session.ts');
  assert.match(session, /token_hash != \?[\s\S]*ORDER BY created_at DESC, token_hash DESC LIMIT \?/);
  assert.match(session, /material\.policy\.maxActive - 1/);
});

test('별도 copy에 백업을 복원해 무결성, trigger, 쓰기 가능성을 검증한다', () => {
  const directory = mkdtempSync(join(tmpdir(), 'samjung-fms-restore-'));
  const sourcePath = join(directory, 'source.sqlite');
  const backupPath = join(directory, 'backup.sqlite');
  const runtime = text('db/simple-service.ts');
  const expectedBlock = runtime.slice(
    runtime.indexOf('export const EXPECTED_INTEGRITY_TRIGGERS'),
    runtime.indexOf('] as const;', runtime.indexOf('export const EXPECTED_INTEGRITY_TRIGGERS')),
  );
  const expectedTriggerNames = [...expectedBlock.matchAll(/'([a-z0-9_]+)'/g)]
    .map((match) => match[1]).sort();
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec('PRAGMA foreign_keys = ON');
    const migrations = readdirSync(new URL('drizzle/', root))
      .filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
    for (const name of migrations) apply(source, text(`drizzle/${name}`));
    const triggers = [...runtime.matchAll(/db\.prepare\(`(CREATE TRIGGER IF NOT EXISTS[\s\S]*?)`\),/g)]
      .map((match) => match[1]);
    const triggerNames = triggers.map((trigger) => (
      /CREATE TRIGGER IF NOT EXISTS ([a-z0-9_]+)/.exec(trigger)?.[1] ?? ''
    )).sort();
    assert.equal(expectedTriggerNames.length, 31);
    assert.deepEqual(triggerNames, expectedTriggerNames);
    for (const trigger of triggers) source.exec(trigger);
    source.exec(`UPDATE fms_system_state
      SET trigger_version = 1, migration_status = 'READY', last_activated_release = 'v0.9.0-internal'
      WHERE id = 1 AND schema_version = 10 AND trigger_version = 0 AND migration_status = 'MIGRATING'`);
    source.exec(`
      INSERT INTO fms_organizations
        (id,name,slug,status,timezone,created_at,updated_at)
        VALUES (99,'복구 검증 조직','restore-test','ACTIVE','Asia/Seoul','2026-08-31','2026-08-31');
      INSERT INTO fms_companies
        (id,organization_id,code,name,status,timezone,created_at,updated_at)
        VALUES (99,99,'RESTORE_TEST','복구 검증 회사','ACTIVE','Asia/Seoul','2026-08-31','2026-08-31');
      INSERT INTO fms_users
        (id,name,login_id,password_hash,password_salt,organization_id,company_id,role,is_active,
          must_change_password,created_at,updated_at,deleted_at)
        VALUES (99,'복구 직원','restore_employee','hash','salt',99,99,'EMPLOYEE',1,0,'2026-08-31','2026-08-31',NULL);
      INSERT INTO employee_status_events
        (organization_id,company_id,employee_id,event_type,status_date,occurred_at,created_at,
          performed_by_user_id,source,note,request_key)
        VALUES (99,99,99,'CLOCK_IN','2026-08-31','2026-08-31T00:00:00.000Z',
          '2026-08-31T00:00:00.000Z',99,'EMPLOYEE','','restore_clock_in');
    `);
    const escaped = backupPath.replaceAll("'", "''");
    source.exec(`VACUUM INTO '${escaped}'`);
  } finally {
    source.close();
  }

  const restored = new DatabaseSync(backupPath);
  try {
    restored.exec('PRAGMA foreign_keys = ON');
    assert.equal(restored.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length, 0);
    const restoredTriggerNames = restored.prepare(
      "SELECT name FROM sqlite_schema WHERE type='trigger' ORDER BY name",
    ).all().map((row) => String(row.name));
    assert.deepEqual(restoredTriggerNames, expectedTriggerNames);
    assert.deepEqual({ ...restored.prepare(`SELECT schema_version, trigger_version, migration_status
      FROM fms_system_state WHERE id = 1`).get() }, {
      schema_version: 10, trigger_version: 1, migration_status: 'READY',
    });
    assert.equal(restored.prepare('SELECT COUNT(*) AS count FROM employee_status_events').get()?.count, 1);
    restored.exec(`INSERT INTO employee_status_events
      (organization_id,company_id,employee_id,event_type,status_date,occurred_at,created_at,
        performed_by_user_id,source,note,request_key)
      VALUES (99,99,99,'CLOCK_OUT','2026-08-31','2026-08-31T09:00:00.000Z',
        '2026-08-31T09:00:00.000Z',99,'EMPLOYEE','','restore_clock_out')`);
    assert.equal(restored.prepare('SELECT COUNT(*) AS count FROM employee_status_events').get()?.count, 2);
  } finally {
    restored.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
