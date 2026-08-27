import { ensureSimpleDatabase, getSimpleD1, hashSessionToken } from './simple-service';

const WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LIMIT = 5;
const ADDRESS_LIMIT = 20;

type FailureKeys = { login: string; address: string };

async function failureKeys(loginId: string, request: Request): Promise<FailureKeys> {
  const address = request.headers.get('cf-connecting-ip')
    ?? request.headers.get('true-client-ip')
    ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    ?? 'local-or-unknown';
  return {
    login: await hashSessionToken(`login:${loginId.toLocaleLowerCase()}`),
    address: await hashSessionToken(`address:${address}`),
  };
}

export async function isLoginBlocked(loginId: string, request: Request) {
  await ensureSimpleDatabase();
  const keys = await failureKeys(loginId, request);
  const cutoff = Date.now() - WINDOW_MS;
  const db = getSimpleD1();
  await db.prepare('DELETE FROM fms_login_failures WHERE failed_at < ?').bind(cutoff).run();
  const rows = await db.prepare(`SELECT key_hash, COUNT(*) AS failure_count
    FROM fms_login_failures WHERE key_hash IN (?, ?) AND failed_at >= ? GROUP BY key_hash`)
    .bind(keys.login, keys.address, cutoff).all<{ key_hash: string; failure_count: number }>();
  const counts = new Map(rows.results.map((row) => [row.key_hash, Number(row.failure_count)]));
  return (counts.get(keys.login) ?? 0) >= LOGIN_LIMIT || (counts.get(keys.address) ?? 0) >= ADDRESS_LIMIT;
}

export async function recordLoginFailure(loginId: string, request: Request) {
  const keys = await failureKeys(loginId, request);
  const db = getSimpleD1();
  const now = Date.now();
  await db.batch([
    db.prepare('INSERT INTO fms_login_failures (key_hash, failed_at) VALUES (?, ?)').bind(keys.login, now),
    db.prepare('INSERT INTO fms_login_failures (key_hash, failed_at) VALUES (?, ?)').bind(keys.address, now),
  ]);
}

export async function clearLoginFailures(loginId: string, request: Request) {
  const keys = await failureKeys(loginId, request);
  await getSimpleD1().prepare('DELETE FROM fms_login_failures WHERE key_hash = ?').bind(keys.login).run();
}

export async function delayFailedLogin() {
  const delay = 250 + Math.floor(Math.random() * 201);
  await new Promise((resolve) => setTimeout(resolve, delay));
}
