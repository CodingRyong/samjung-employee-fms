import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';
import { operationalLog } from '@/app/lib/operational-log';
import { ensureSimpleDatabase, getSimpleD1, hashSessionToken, type AppUser } from '@/db/simple-service';

export type MutationScope =
  | 'employee:today'
  | 'auth:password-change'
  | 'admin:operations'
  | 'admin:directory'
  | 'platform:organizations';

export const MUTATION_RATE_POLICIES: Record<MutationScope, { limit: number; windowSeconds: number }> = {
  'employee:today': { limit: 20, windowSeconds: 60 },
  'auth:password-change': { limit: 5, windowSeconds: 15 * 60 },
  'admin:operations': { limit: 60, windowSeconds: 60 },
  'admin:directory': { limit: 30, windowSeconds: 5 * 60 },
  'platform:organizations': { limit: 10, windowSeconds: 15 * 60 },
};

export async function consumeMutationRateLimit(user: AppUser, scope: MutationScope) {
  await ensureSimpleDatabase();
  const policy = MUTATION_RATE_POLICIES[scope];
  const testNow = env.FMS_APP_ENVIRONMENT === 'local-production'
    ? Number(env.FMS_RATE_LIMIT_TEST_NOW_MS)
    : Number.NaN;
  const nowSeconds = Number.isFinite(testNow) ? Math.floor(testNow / 1000) : Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(nowSeconds / policy.windowSeconds) * policy.windowSeconds;
  const keyHash = await hashSessionToken(
    `mutation:v1:${user.organizationId}:${user.id}:${scope}`,
  );
  const db = getSimpleD1();
  const results = await db.batch([
    db.prepare(`INSERT INTO fms_request_limits
        (key_hash, window_start, request_count, updated_at) VALUES (?, ?, 1, ?)
      ON CONFLICT(key_hash, window_start) DO UPDATE SET
        request_count = request_count + 1, updated_at = excluded.updated_at`)
      .bind(keyHash, windowStart, nowSeconds),
    db.prepare(`SELECT request_count FROM fms_request_limits
      WHERE key_hash = ? AND window_start = ?`).bind(keyHash, windowStart),
  ]);
  const countRow = results[1]?.results?.[0] as { request_count?: number } | undefined;
  const count = Number(countRow?.request_count ?? policy.limit + 1);
  if (count === 1) {
    try {
      await db.prepare('DELETE FROM fms_request_limits WHERE updated_at < ?')
        .bind(nowSeconds - 86_400).run();
    } catch {
      operationalLog('warn', 'rate-limit.cleanup.failed', { reason: 'DATABASE_ERROR' });
    }
  }
  const resetAt = windowStart + policy.windowSeconds;
  return {
    allowed: count <= policy.limit,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - count),
    retryAfterSeconds: Math.max(1, resetAt - nowSeconds),
    resetAt,
  };
}

export async function enforceMutationRateLimit(user: AppUser, scope: MutationScope) {
  let result: Awaited<ReturnType<typeof consumeMutationRateLimit>>;
  try {
    result = await consumeMutationRateLimit(user, scope);
  } catch {
    operationalLog('error', 'rate-limit.enforcement.failed', { reason: 'DATABASE_ERROR' });
    return NextResponse.json({ error: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, {
      status: 503,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
  if (result.allowed) return null;
  return NextResponse.json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' }, {
    status: 429,
    headers: {
      'Cache-Control': 'private, no-store',
      'Retry-After': String(result.retryAfterSeconds),
      'X-RateLimit-Limit': String(result.limit),
      'X-RateLimit-Remaining': String(result.remaining),
      'X-RateLimit-Reset': String(result.resetAt),
    },
  });
}
