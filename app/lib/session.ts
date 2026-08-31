import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  type AppRole, type AppUser, ensureSimpleDatabase, getSimpleD1, hashSessionToken, randomToken, userFromRow,
} from '@/db/simple-service';

export const SESSION_COOKIE = 'samjung_fms_session';

const SESSION_POLICIES: Record<AppRole, { durationMs: number; maxActive: number }> = {
  EMPLOYEE: { durationMs: 7 * 24 * 60 * 60 * 1000, maxActive: 5 },
  ORG_ADMIN: { durationMs: 12 * 60 * 60 * 1000, maxActive: 3 },
  PLATFORM_ADMIN: { durationMs: 8 * 60 * 60 * 1000, maxActive: 2 },
};

export function homeForRole(role: AppRole) {
  if (role === 'PLATFORM_ADMIN') return '/platform';
  if (role === 'ORG_ADMIN') return '/owner';
  return '/today';
}

async function sessionMaterial(role: AppRole) {
  const policy = SESSION_POLICIES[role];
  const token = randomToken();
  const tokenHash = await hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + policy.durationMs);
  return { token, tokenHash, now, expires, policy };
}

export async function createAppSession(userId: number, role: AppRole) {
  await ensureSimpleDatabase();
  const material = await sessionMaterial(role);
  const db = getSimpleD1();
  await db.batch([
    db.prepare('DELETE FROM fms_sessions WHERE expires_at <= ?').bind(material.now.toISOString()),
    db.prepare('INSERT INTO fms_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(material.tokenHash, userId, material.expires.toISOString(), material.now.toISOString()),
    db.prepare(`DELETE FROM fms_sessions WHERE user_id = ? AND token_hash != ? AND token_hash NOT IN (
      SELECT token_hash FROM fms_sessions WHERE user_id = ? AND token_hash != ?
      ORDER BY created_at DESC, token_hash DESC LIMIT ?
    )`).bind(
      userId, material.tokenHash, userId, material.tokenHash, material.policy.maxActive - 1,
    ),
  ]);
  return { token: material.token, expires: material.expires };
}

export async function replacePasswordAndAppSession(
  user: AppUser,
  credentials: { hash: string; salt: string },
) {
  await ensureSimpleDatabase();
  const material = await sessionMaterial(user.role);
  const db = getSimpleD1();
  await db.batch([
    db.prepare(`UPDATE fms_users
      SET password_hash = ?, password_salt = ?, must_change_password = 0, updated_at = ? WHERE id = ?`)
      .bind(credentials.hash, credentials.salt, material.now.toISOString(), user.id),
    db.prepare('DELETE FROM fms_sessions WHERE user_id = ?').bind(user.id),
    db.prepare('INSERT INTO fms_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(material.tokenHash, user.id, material.expires.toISOString(), material.now.toISOString()),
    db.prepare('DELETE FROM fms_sessions WHERE expires_at <= ?').bind(material.now.toISOString()),
  ]);
  return { token: material.token, expires: material.expires };
}

export async function getCurrentAppUser(): Promise<AppUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  await ensureSimpleDatabase();
  const tokenHash = await hashSessionToken(token);
  const row = await getSimpleD1().prepare(`SELECT u.*, c.name AS company_name,
      o.name AS organization_name, o.slug AS organization_slug,
      o.status AS organization_status, o.timezone AS organization_timezone
    FROM fms_sessions s
    JOIN fms_users u ON u.id = s.user_id
    JOIN fms_companies c ON c.id = u.company_id AND c.organization_id = u.organization_id
    JOIN fms_organizations o ON o.id = u.organization_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1 AND u.deleted_at IS NULL
      AND (u.role = 'PLATFORM_ADMIN' OR (o.status = 'ACTIVE' AND c.status = 'ACTIVE'))`)
    .bind(tokenHash, new Date().toISOString()).first<Record<string, unknown>>();
  return row ? userFromRow(row) : null;
}

export async function deleteCurrentSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return;
  await ensureSimpleDatabase();
  await getSimpleD1().prepare('DELETE FROM fms_sessions WHERE token_hash = ?')
    .bind(await hashSessionToken(token)).run();
}

export async function requireAppUser(role?: AppRole | AppRole[]) {
  const user = await getCurrentAppUser();
  if (!user) redirect('/');
  if (user.mustChangePassword && role) redirect('/change-password');
  const roles = role ? (Array.isArray(role) ? role : [role]) : null;
  if (roles && !roles.includes(user.role)) redirect(homeForRole(user.role));
  return user;
}

export const appSessionCookieOptions = (expires: Date) => ({
  httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/', expires,
});
