import { NextResponse } from 'next/server';
import { requireEmployee } from '@/app/lib/authorization';
import { isEmployeeAction, isRequestKey } from '@/app/lib/fms-domain';
import { enforceMutationRateLimit } from '@/app/lib/mutation-rate-limit';
import { validateMutationRequest } from '@/app/lib/request-security';
import {
  applyEmployeeAction, getEmployeeToday, operationErrorResponse, replayEmployeeAction,
} from '@/db/fms-operations';

export async function GET() {
  const auth = await requireEmployee();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json(await getEmployeeToday(auth.user));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const auth = await requireEmployee();
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null) as {
    action?: unknown;
    siteName?: string;
    expectedEndTime?: string;
    requestKey?: unknown;
  } | null;
  if (!body || !isEmployeeAction(body.action) || !isRequestKey(body.requestKey)) {
    return NextResponse.json({ error: '요청 내용을 확인해 주세요.' }, { status: 400 });
  }
  const input = {
    action: body.action,
    siteName: body.siteName,
    expectedEndTime: body.expectedEndTime,
    requestKey: body.requestKey,
  };
  try {
    const replay = await replayEmployeeAction(auth.user, input);
    if (replay) return NextResponse.json(replay);
    const limited = await enforceMutationRateLimit(auth.user, 'employee:today');
    if (limited) return limited;
    return NextResponse.json(await applyEmployeeAction(auth.user, input));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
