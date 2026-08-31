import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/app/lib/authorization';
import { isRequestKey, normalizeAdminReason } from '@/app/lib/fms-domain';
import { enforceMutationRateLimit } from '@/app/lib/mutation-rate-limit';
import { validateMutationRequest } from '@/app/lib/request-security';
import { operationErrorResponse } from '@/db/fms-operations';
import {
  changeOrganizationStatus,
  createOrganization,
  listMigrationIssues,
  listOrganizations,
} from '@/db/tenant-operations';

export async function GET(request: Request) {
  const auth = await requirePlatformAdmin();
  if (auth.response) return auth.response;
  const idValue = new URL(request.url).searchParams.get('id');
  const organizationId = idValue ? Number(idValue) : undefined;
  if (idValue && !Number.isInteger(organizationId)) {
    return NextResponse.json({ error: '조직 식별자를 확인해 주세요.' }, { status: 400 });
  }
  const organizations = await listOrganizations(organizationId);
  if (organizationId && organizations.length === 0) {
    return NextResponse.json({ error: '조직을 찾을 수 없습니다.' }, { status: 404 });
  }
  return NextResponse.json({ organizations, migrationIssues: await listMigrationIssues() });
}

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const auth = await requirePlatformAdmin();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'platform:organizations');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as {
    name?: string; slug?: string; timezone?: string; companyName?: string;
    adminName?: string; adminLoginId?: string; adminPassword?: string; requestKey?: unknown;
  } | null;
  if (!body || !isRequestKey(body.requestKey)) {
    return NextResponse.json({ error: '요청 내용을 확인해 주세요.' }, { status: 400 });
  }
  try {
    const id = await createOrganization(auth.user, {
      name: body.name ?? '', slug: body.slug ?? '', timezone: body.timezone ?? 'Asia/Seoul',
      companyName: body.companyName ?? '', adminName: body.adminName ?? '',
      adminLoginId: body.adminLoginId ?? '', adminPassword: body.adminPassword ?? '',
      requestKey: body.requestKey,
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}

export async function PATCH(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const auth = await requirePlatformAdmin();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'platform:organizations');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as {
    id?: number; status?: string; reason?: unknown; requestKey?: unknown;
  } | null;
  const id = Number(body?.id);
  const status = body?.status;
  const reason = normalizeAdminReason(body?.reason);
  if (!Number.isInteger(id) || !['ACTIVE', 'SUSPENDED', 'ARCHIVED'].includes(status ?? '')
    || !reason || !isRequestKey(body?.requestKey)) {
    return NextResponse.json({ error: '조직 상태와 변경 사유를 확인해 주세요.' }, { status: 400 });
  }
  try {
    await changeOrganizationStatus(
      auth.user, id, status as 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED', reason, body.requestKey,
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
