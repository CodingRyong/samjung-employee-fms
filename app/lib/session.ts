import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  type AppRole, type AppUser, ensureSimpleDatabase, getSimpleD1, hashSessionToken, randomToken, userFromRow,
} from '@/db/simple-service';

export const SESSION_COOKIE = 'samjung_fms_session';
const SESSION_DAYS = 7;

export function homeForRole(role: AppRole) {
  if (role === 'PLATFORM_ADMIN') return '/platform';
  if (role === 'ORG_ADMIN') return '/owner';
  return '/today';
}

export async function createAppSession(userId: number) {
  await ensureSimpleDatabase();
  const token = randomToken();
  const tokenHash = await hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await getSimpleD1().prepare('INSERT INTO fms_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, userId, expires.toISOString(), now.toISOString()).run();
  return { token, expires };
}

export async function replaceAppSessions(userId: number) {
  await ensureSimpleDatabase();
  const token = randomToken();
  const tokenHash = await hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const db = getSimpleD1();
  await db.batch([
    db.prepare('DELETE FROM fms_sessions WHERE user_id = ?').bind(userId),
    db.prepare('INSERT INTO fms_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(tokenHash, userId, expires.toISOString(), now.toISOString()),
  ]);
  return { token, expires };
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
  if (!row) {
    await getSimpleD1().prepare('DELETE FROM fms_sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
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
