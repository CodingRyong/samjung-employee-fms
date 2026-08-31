import { NextResponse } from 'next/server';
import { operationalLog } from '@/app/lib/operational-log';
import { validateMutationRequest } from '@/app/lib/request-security';
import { appSessionCookieOptions, createAppSession, homeForRole, SESSION_COOKIE } from '@/app/lib/session';
import {
  clearLoginFailures, delayFailedLogin, isLoginBlocked, recordLoginFailure,
} from '@/db/login-throttle';
import { findUserForLogin, userFromRow, verifyPassword } from '@/db/simple-service';

const DUMMY_SALT = '00000000000000000000000000000000';
const DUMMY_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });

  const body = await request.json().catch(() => null) as { loginId?: string; password?: string } | null;
  const loginId = body?.loginId?.trim().toLowerCase().slice(0, 40) ?? '';
  const password = body?.password ?? '';
  if (!loginId || !password || password.length > 128) {
    operationalLog('warn', 'auth.login.rejected', { reason: 'INVALID_INPUT' });
    return NextResponse.json({ error: '아이디와 비밀번호를 확인해 주세요.' }, { status: 400 });
  }

  if (await isLoginBlocked(loginId, request)) {
    operationalLog('warn', 'auth.login.blocked', { reason: 'RATE_LIMIT' });
    await delayFailedLogin();
    return NextResponse.json(
      { error: '로그인 시도가 너무 많습니다. 15분 뒤 다시 시도해 주세요.' },
      { status: 429, headers: { 'Retry-After': '900' } },
    );
  }

  const row = await findUserForLogin(loginId);
  const verified = row
    ? await verifyPassword(password, String(row.password_salt), String(row.password_hash))
    : await verifyPassword(password, DUMMY_SALT, DUMMY_HASH);

  if (!row || !verified) {
    const newlyBlocked = await recordLoginFailure(loginId, request);
    operationalLog('warn', newlyBlocked ? 'auth.login.blocked' : 'auth.login.failure', {
      reason: newlyBlocked ? 'RATE_LIMIT' : 'INVALID_CREDENTIALS',
    });
    await delayFailedLogin();
    if (newlyBlocked) {
      return NextResponse.json(
        { error: '로그인 시도가 너무 많습니다. 15분 뒤 다시 시도해 주세요.' },
        { status: 429, headers: { 'Retry-After': '900' } },
      );
    }
    return NextResponse.json({ error: '아이디 또는 비밀번호를 확인해 주세요.' }, { status: 401 });
  }

  await clearLoginFailures(loginId, request);
  const user = userFromRow(row);
  const session = await createAppSession(user.id, user.role);
  const redirectTo = user.mustChangePassword ? '/change-password' : homeForRole(user.role);
  const response = NextResponse.json({ redirectTo });
  response.cookies.set(SESSION_COOKIE, session.token, appSessionCookieOptions(session.expires));
  return response;
}
