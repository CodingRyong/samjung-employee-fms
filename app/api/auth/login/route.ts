import { NextResponse } from 'next/server';
import { appSessionCookieOptions, createAppSession, SESSION_COOKIE } from '@/app/lib/session';
import { findUserForLogin, userFromRow, verifyPassword } from '@/db/simple-service';

export async function POST(request: Request) {
  const body = await request.json() as { loginId?: string; password?: string };
  const loginId = body.loginId?.trim().toLowerCase().slice(0, 40) ?? '';
  const password = body.password ?? '';
  if (!loginId || !password) return NextResponse.json({ error: '아이디와 비밀번호를 모두 입력해 주세요.' }, { status: 400 });
  const row = await findUserForLogin(loginId);
  if (!row || !(await verifyPassword(password, String(row.password_salt), String(row.password_hash)))) {
    return NextResponse.json({ error: '아이디 또는 비밀번호를 확인해 주세요.' }, { status: 401 });
  }
  const user = userFromRow(row);
  const session = await createAppSession(user.id);
  const response = NextResponse.json({ redirectTo: user.role === 'OWNER' ? '/owner' : '/today' });
  response.cookies.set(SESSION_COOKIE, session.token, appSessionCookieOptions(session.expires));
  return response;
}
