import { NextResponse } from 'next/server';
import { getCurrentAppUser } from '@/app/lib/session';
import { ensureSimpleDatabase, getSimpleD1, type AppRole, type AppUser } from '@/db/simple-service';

type ApiAuthorization = { user: AppUser; response?: never } | { user?: never; response: NextResponse };

export async function requireAuthenticatedUser(): Promise<ApiAuthorization> {
  const user = await getCurrentAppUser();
  if (!user) return { response: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };
  if (user.mustChangePassword) {
    return { response: NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.' }, { status: 403 }) };
  }
  return { user };
}

async function requireRole(roles: readonly AppRole[], message: string): Promise<ApiAuthorization> {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth;
  if (!roles.includes(auth.user.role)) {
    return { response: NextResponse.json({ error: message }, { status: 403 }) };
  }
  return auth;
}

export function requireEmployee() {
  return requireRole(['EMPLOYEE'], '직원 권한이 필요합니다.');
}

export function requireOrgAdmin() {
  // The migrated Samjung platform owner retains a home organization and can operate that tenant.
  return requireRole(['ORG_ADMIN', 'PLATFORM_ADMIN'], '조직 관리자 권한이 필요합니다.');
}

export function requirePlatformAdmin() {
  return requireRole(['PLATFORM_ADMIN'], '플랫폼 관리자 권한이 필요합니다.');
}

export function assertSameOrganization(user: AppUser, organizationId: number) {
  if (user.organizationId !== organizationId && user.role !== 'PLATFORM_ADMIN') {
    throw new Error('ORGANIZATION_ACCESS_DENIED');
  }
}

export async function canAccessCompany(user: AppUser, companyId: number, includeInactive = false) {
  await ensureSimpleDatabase();
  const row = await getSimpleD1().prepare(`SELECT 1 AS allowed FROM fms_companies
    WHERE id = ? AND organization_id = ? AND (? = 1 OR status = 'ACTIVE')`)
    .bind(companyId, user.organizationId, includeInactive ? 1 : 0).first();
  return Boolean(row);
}
