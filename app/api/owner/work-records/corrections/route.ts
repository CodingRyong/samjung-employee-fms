import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { isRequestKey, normalizeAdminReason, STATUS_EVENT_TYPES, WORK_STATUS_CODES,
  type StatusEventType, type WorkStatusCode } from '@/app/lib/fms-domain';
import { enforceMutationRateLimit } from '@/app/lib/mutation-rate-limit';
import { validateMutationRequest } from '@/app/lib/request-security';
import { applyWorkCorrection } from '@/db/admin-operations';
import { operationErrorResponse } from '@/db/fms-operations';

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:operations');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const kind = body?.kind;
  const reason = normalizeAdminReason(body?.reason);
  const employeeId = Number(body?.employeeId);
  const eventId = body?.eventId == null ? undefined : Number(body.eventId);
  const eventType = STATUS_EVENT_TYPES.includes(body?.eventType as StatusEventType)
    ? body?.eventType as StatusEventType : undefined;
  const status = WORK_STATUS_CODES.includes(body?.status as WorkStatusCode)
    ? body?.status as WorkStatusCode : undefined;
  if (!['ADD_EVENT', 'TIME_CORRECTION', 'STATUS_CORRECTION'].includes(String(kind))
    || !Number.isInteger(employeeId) || !reason || !isRequestKey(body?.requestKey)
    || typeof body?.statusDate !== 'string' || typeof body?.time !== 'string') {
    return NextResponse.json({ error: !reason ? '정정 사유를 2자 이상 입력해 주세요.' : '정정 내용을 확인해 주세요.' }, { status: 400 });
  }
  try {
    const result = await applyWorkCorrection(auth.user, {
      kind: kind as 'ADD_EVENT' | 'TIME_CORRECTION' | 'STATUS_CORRECTION',
      employeeId,
      statusDate: body.statusDate,
      eventId,
      eventType,
      status,
      time: body.time,
      siteName: typeof body.siteName === 'string' ? body.siteName : undefined,
      expectedEndTime: typeof body.expectedEndTime === 'string' ? body.expectedEndTime : undefined,
      reason,
      requestKey: body.requestKey,
      confirmConflict: body.confirmConflict === true,
    });
    return NextResponse.json(result, { status: result.ok === false ? 409 : 200 });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
