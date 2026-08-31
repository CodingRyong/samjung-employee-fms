import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { isRequestKey, normalizeAdminReason, normalizeStatusInput } from '@/app/lib/fms-domain';
import { enforceMutationRateLimit } from '@/app/lib/mutation-rate-limit';
import { validateMutationRequest } from '@/app/lib/request-security';
import { correctEmployeeStatus, operationErrorResponse } from '@/db/fms-operations';

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:operations');
  if (limited) return limited;

  const body = await request.json().catch(() => null) as {
    employeeId?: number;
    status?: string;
    siteName?: string;
    expectedEndTime?: string;
    reason?: unknown;
    requestKey?: unknown;
  } | null;
  const employeeId = Number(body?.employeeId);
  const normalized = normalizeStatusInput(body ?? {}, true);
  const reason = normalizeAdminReason(body?.reason);
  if (!Number.isInteger(employeeId) || !normalized.ok || !reason || !isRequestKey(body?.requestKey)) {
    const error = !normalized.ok ? normalized.error
      : !reason ? '수정 사유를 2자 이상 입력해 주세요.'
        : '직원과 요청 내용을 확인해 주세요.';
    return NextResponse.json({ error }, { status: 400 });
  }
  try {
    const employee = await correctEmployeeStatus(auth.user, {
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
