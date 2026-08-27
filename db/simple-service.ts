import { env } from 'cloudflare:workers';

export type AppRole = 'EMPLOYEE' | 'OWNER';
export type DailyStatusCode = 'WORK' | 'OUTSIDE' | 'LEAVE';

export type AppUser = {
  id: number;
  name: string;
  loginId: string;
  companyId: number;
  companyName: string;
  role: AppRole;
  isActive: boolean;
};

const companies = [
  [1, 'COMPANY_ENG', '삼정건설이엔지'],
  [2, 'COMPANY_ARCH', '삼정이엔씨건축사사무소'],
  [3, 'COMPANY_ENM', '삼정이엔엠'],
] as const;

const seedUsers = [
  [1, '사장님', 'owner', 1, 'OWNER'],
  [2, '김철수', 'employee', 3, 'EMPLOYEE'],
  [3, '박영수', 'user02', 1, 'EMPLOYEE'],
  [4, '이성호', 'user03', 2, 'EMPLOYEE'],
  [5, '최은정', 'user04', 1, 'EMPLOYEE'],
  [6, '정민수', 'user05', 2, 'EMPLOYEE'],
  [7, '한서연', 'user06', 3, 'EMPLOYEE'],
  [8, '윤재호', 'user07', 1, 'EMPLOYEE'],
  [9, '강유진', 'user08', 2, 'EMPLOYEE'],
  [10, '임도현', 'user09', 3, 'EMPLOYEE'],
  [11, '서지훈', 'user10', 1, 'EMPLOYEE'],
  [12, '오수빈', 'user11', 2, 'EMPLOYEE'],
  [13, '문태성', 'user12', 3, 'EMPLOYEE'],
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
  const db = getSimpleD1();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_companies (
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, login_id TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, company_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'EMPLOYEE', is_active INTEGER NOT NULL DEFAULT 1, deleted_at TEXT,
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
    db.prepare(`CREATE TABLE IF NOT EXISTS fms_sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES fms_users(id)
    )`),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_fms_users_login_id ON fms_users(login_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_users_company_active ON fms_users(company_id, is_active)'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_statuses_user_date ON daily_statuses(user_id, status_date)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_statuses_date_status ON daily_statuses(status_date, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_daily_status_history_user_created ON daily_status_history(user_id, created_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_sessions_user ON fms_sessions(user_id)'),
  ]);

  const userColumns = await db.prepare('PRAGMA table_info(fms_users)').all<{ name: string }>();
  if (!userColumns.results.some((column) => column.name === 'deleted_at')) {
    await db.prepare('ALTER TABLE fms_users ADD COLUMN deleted_at TEXT').run();
  }

  const now = new Date().toISOString();
  await db.batch(companies.map(([id, code, name]) =>
    db.prepare('INSERT OR IGNORE INTO fms_companies (id, code, name, created_at) VALUES (?, ?, ?, ?)').bind(id, code, name, now),
  ));

  for (const [id, name, loginId, companyId, role] of seedUsers) {
    const password = role === 'OWNER' ? env.FMS_OWNER_PASSWORD : env.FMS_EMPLOYEE_INITIAL_PASSWORD;
    if (!password || password.length < 4) continue;
    const exists = await db.prepare('SELECT id FROM fms_users WHERE id = ? OR login_id = ?').bind(id, loginId).first();
    if (exists) continue;
    const salt = randomHex(16);
    const passwordHash = await hashPassword(password, salt);
    await db.prepare(`INSERT INTO fms_users
      (id, name, login_id, password_hash, password_salt, company_id, role, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
      .bind(id, name, loginId, passwordHash, salt, companyId, role, now, now).run();
  }

  if (koreanDate() === '2026-08-26') await seedPreviewStatuses();
}

async function seedPreviewStatuses() {
  const db = getSimpleD1();
  const rows = [
    [2, 'WORK', null, null, '08:52'], [3, 'OUTSIDE', '강남 OO빌딩', '16:00', '09:15'],
    [4, 'LEAVE', null, null, '08:30'], [5, 'WORK', null, null, '08:41'],
    [6, 'OUTSIDE', '수원 OO아파트', '17:30', '10:05'], [7, 'WORK', null, null, '08:48'],
    [8, 'WORK', null, null, '09:02'], [9, 'LEAVE', null, null, '08:20'],
    [10, 'OUTSIDE', '성남 OO센터', '15:00', '09:40'], [11, 'WORK', null, null, '08:57'],
  ] as const;
  for (const [userId, status, siteName, expectedEndTime, changedTime] of rows) {
    const createdAt = `2026-08-26T${changedTime}:00+09:00`;
    await db.prepare(`INSERT OR IGNORE INTO daily_statuses
      (user_id, status_date, status, site_name, expected_end_time, updated_at) VALUES (?, '2026-08-26', ?, ?, ?, ?)`)
      .bind(userId, status, siteName, expectedEndTime, createdAt).run();
    await db.prepare(`INSERT INTO daily_status_history
      (user_id, status_date, status, site_name, expected_end_time, changed_by_user_id, created_at)
      SELECT ?, '2026-08-26', ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM daily_status_history WHERE user_id = ? AND created_at = ?)`)
      .bind(userId, status, siteName, expectedEndTime, userId, createdAt, userId, createdAt).run();
  }
}

export function userFromRow(row: Record<string, unknown>): AppUser {
  return {
    id: Number(row.id), name: String(row.name), loginId: String(row.login_id),
    companyId: Number(row.company_id), companyName: String(row.company_name),
    role: String(row.role) as AppRole, isActive: Boolean(row.is_active),
  };
}

export async function findUserForLogin(loginId: string) {
  await ensureSimpleDatabase();
  return getSimpleD1().prepare(`SELECT u.*, c.name AS company_name FROM fms_users u
    JOIN fms_companies c ON c.id = u.company_id WHERE u.login_id = ? AND u.is_active = 1 AND u.deleted_at IS NULL`)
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

export function randomToken() { return randomHex(32); }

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
