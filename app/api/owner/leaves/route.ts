import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { isRequestKey, normalizeAdminReason } from '@/app/lib/fms-domain';
import { enforceMutationRateLimit } from '@/app/lib/mutation-rate-limit';
import { validateMutationRequest } from '@/app/lib/request-security';
import { applyLeaveMutation, listOwnerLeaves } from '@/db/admin-operations';
import { operationErrorResponse } from '@/db/fms-operations';

function numberParam(search: URLSearchParams, name: string) {
  const value = search.get(name);
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

export async function GET(request: Request) {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const search = new URL(request.url).searchParams;
  const state = search.get('state');
  try {
    return NextResponse.json(await listOwnerLeaves(auth.user, {
      month: search.get('month') ?? undefined,
      date: search.get('date') ?? undefined,
      companyId: numberParam(search, 'company'),
      employee: search.get('employee') ?? undefined,
      employeeId: numberParam(search, 'employeeId'),
      state: state === 'ACTIVE' || state === 'CANCELLED' || state === 'ALL' ? state : undefined,
      page: numberParam(search, 'page'),
      pageSize: numberParam(search, 'pageSize'),
    }));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}

async function mutate(request: Request, action: 'REGISTER' | 'UPDATE' | 'CANCEL') {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:operations');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const reason = normalizeAdminReason(body?.reason ?? (action === 'REGISTER' ? body?.memo : null));
  if (!reason || !isRequestKey(body?.requestKey)) {
    return NextResponse.json({ error: !reason ? '처리 사유를 2자 이상 입력해 주세요.' : '요청 내용을 확인해 주세요.' }, { status: 400 });
  }
  try {
    const result = await applyLeaveMutation(auth.user, {
      action,
      leaveId: body?.leaveId == null ? undefined : Number(body.leaveId),
      employeeId: body?.employeeId == null ? undefined : Number(body.employeeId),
      leaveDate: typeof body?.leaveDate === 'string' ? body.leaveDate : undefined,
      memo: typeof body?.memo === 'string' ? body.memo : undefined,
      reason,
      requestKey: body.requestKey,
      confirmConflict: body?.confirmConflict === true,
    });
    return NextResponse.json(result, { status: result.ok === false ? 409 : 200 });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}

export function POST(request: Request) { return mutate(request, 'REGISTER'); }
export function PATCH(request: Request) { return mutate(request, 'UPDATE'); }
export function DELETE(request: Request) { return mutate(request, 'CANCEL'); }
