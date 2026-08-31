import { NextResponse } from 'next/server';
import { isRequestKey, normalizeAdminReason, normalizeStatusInput } from '@/app/lib/fms-domain';
import { validateMutationRequest } from '@/app/lib/request-security';
import { getCurrentAppUser } from '@/app/lib/session';
import { correctEmployeeStatus, operationErrorResponse } from '@/db/fms-operations';

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const owner = await getCurrentAppUser();
  if (!owner) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (owner.role !== 'OWNER') return NextResponse.json({ error: 'OWNER 권한이 필요합니다.' }, { status: 403 });
  if (owner.mustChangePassword) return NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.' }, { status: 403 });

  const body = await request.json().catch(() => null) as {
    employeeId?: number;
    userId?: number;
    status?: string;
    siteName?: string;
    expectedEndTime?: string;
    reason?: unknown;
    requestKey?: unknown;
  } | null;
  const employeeId = Number(body?.employeeId ?? body?.userId);
  const normalized = normalizeStatusInput(body ?? {}, true);
  const reason = normalizeAdminReason(body?.reason);
  if (!Number.isInteger(employeeId) || !normalized.ok || !reason || !isRequestKey(body?.requestKey)) {
    const error = !normalized.ok ? normalized.error
      : !reason ? '수정 사유를 2자 이상 입력해 주세요.'
        : '직원과 요청 내용을 확인해 주세요.';
    return NextResponse.json({ error }, { status: 400 });
  }
  try {
    const employee = await correctEmployeeStatus(owner, {
      employeeId,
      status: normalized.value.status,
      siteName: normalized.value.siteName ?? undefined,
      expectedEndTime: normalized.value.expectedEndTime ?? undefined,
      reason,
      requestKey: body.requestKey,
    });
    return NextResponse.json({ ok: true, employee });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
