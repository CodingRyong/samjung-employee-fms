import { NextResponse } from 'next/server';
import { isEmployeeAction, isRequestKey } from '@/app/lib/fms-domain';
import { validateMutationRequest } from '@/app/lib/request-security';
import { getCurrentAppUser } from '@/app/lib/session';
import { applyEmployeeAction, getEmployeeToday, operationErrorResponse } from '@/db/fms-operations';

async function employeeOrResponse() {
  const user = await getCurrentAppUser();
  if (!user) return { response: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };
  if (user.role !== 'EMPLOYEE') {
    return { response: NextResponse.json({ error: '직원 전용 기능입니다.' }, { status: 403 }) };
  }
  if (user.mustChangePassword) {
    return { response: NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.', code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 }) };
  }
  return { user };
}

export async function GET() {
  const auth = await employeeOrResponse();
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
  const auth = await employeeOrResponse();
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
  try {
    return NextResponse.json(await applyEmployeeAction(auth.user, {
      action: body.action,
      siteName: body.siteName,
      expectedEndTime: body.expectedEndTime,
      requestKey: body.requestKey,
    }));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
