import { env } from 'cloudflare:workers';
import { ensureSimpleDatabase, getSimpleD1, hashSessionToken } from './simple-service';

const WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LIMIT = 5;
const ADDRESS_LIMIT = 20;

type FailureKeys = { account: string; pair: string | null; address: string | null };

type FailureCount = { key_hash: string; failure_count: number };

async function failureKeys(loginId: string, request: Request): Promise<FailureKeys> {
  const cloudflareAddress = request.headers.get('cf-connecting-ip');
  const developmentAddress = request.headers.get('true-client-ip')
    ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const allowDevelopmentAddress = process.env.NODE_ENV !== 'production'
    || env.FMS_APP_ENVIRONMENT === 'local-production';
  const address = cloudflareAddress ?? (allowDevelopmentAddress ? developmentAddress ?? 'local' : null);
  const normalizedLoginId = loginId.toLocaleLowerCase();
  return {
    account: await hashSessionToken(`login:${normalizedLoginId}`),
    pair: address ? await hashSessionToken(`login-address:${normalizedLoginId}:${address}`) : null,
    address: address ? await hashSessionToken(`address:${address}`) : null,
  };
}

function keyLimits(keys: FailureKeys) {
  return new Map([
    [keys.account, LOGIN_LIMIT],
    ...(keys.pair ? [[keys.pair, LOGIN_LIMIT] as const] : []),
    ...(keys.address ? [[keys.address, ADDRESS_LIMIT] as const] : []),
  ]);
}

async function currentFailureCounts(keys: FailureKeys, cutoff: number) {
  const limits = keyLimits(keys);
  const activeKeys = [...limits.keys()];
  const placeholders = activeKeys.map(() => '?').join(',');
  const rows = await getSimpleD1().prepare(`SELECT key_hash, COUNT(*) AS failure_count
    FROM fms_login_failures WHERE key_hash IN (${placeholders}) AND failed_at >= ? GROUP BY key_hash`)
    .bind(...activeKeys, cutoff).all<FailureCount>();
  return { limits, counts: new Map(rows.results.map((row) => [row.key_hash, Number(row.failure_count)])) };
}

export async function isLoginBlocked(loginId: string, request: Request) {
  await ensureSimpleDatabase();
  const keys = await failureKeys(loginId, request);
  const cutoff = Date.now() - WINDOW_MS;
  const db = getSimpleD1();
  await db.prepare('DELETE FROM fms_login_failures WHERE failed_at < ?').bind(cutoff).run();
  const { limits, counts } = await currentFailureCounts(keys, cutoff);
  return [...limits].some(([key, limit]) => (counts.get(key) ?? 0) >= limit);
}

export async function recordLoginFailure(loginId: string, request: Request) {
  const keys = await failureKeys(loginId, request);
  const db = getSimpleD1();
  const now = Date.now();
  const limits = keyLimits(keys);
  const activeKeys = [...limits.keys()];
  const placeholders = activeKeys.map(() => '?').join(',');
  const statements = activeKeys.map((key) => db.prepare(
    'INSERT INTO fms_login_failures (key_hash, failed_at) VALUES (?, ?)',
  ).bind(key, now));
  statements.push(db.prepare(`SELECT key_hash, COUNT(*) AS failure_count
    FROM fms_login_failures WHERE key_hash IN (${placeholders}) AND failed_at >= ? GROUP BY key_hash`)
    .bind(...activeKeys, now - WINDOW_MS));
  const results = await db.batch<FailureCount>(statements);
  const rows = results.at(-1)?.results ?? [];
  const counts = new Map(rows.map((row) => [row.key_hash, Number(row.failure_count)]));
  return [...limits].some(([key, limit]) => (counts.get(key) ?? 0) > limit);
}

export async function clearLoginFailures(loginId: string, request: Request) {
  const keys = await failureKeys(loginId, request);
  const clearKeys = [keys.account, keys.pair].filter((key): key is string => Boolean(key));
  const placeholders = clearKeys.map(() => '?').join(',');
  await getSimpleD1().prepare(`DELETE FROM fms_login_failures WHERE key_hash IN (${placeholders})`)
    .bind(...clearKeys).run();
}

export async function delayFailedLogin() {
  const delay = 250 + Math.floor(Math.random() * 201);
  await new Promise((resolve) => setTimeout(resolve, delay));
}
