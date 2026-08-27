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
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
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
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_sessions_user ON fms_sessions(user_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fms_login_failures_key_time ON fms_login_failures(key_hash, failed_at)'),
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
