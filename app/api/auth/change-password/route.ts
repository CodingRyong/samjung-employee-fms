import { NextResponse } from 'next/server';
import { validateNewPassword } from '@/app/lib/password-policy';
import { validateMutationRequest } from '@/app/lib/request-security';
import {
  appSessionCookieOptions, getCurrentAppUser, replaceAppSessions, SESSION_COOKIE,
} from '@/app/lib/session';
import {
  createPassword, ensureSimpleDatabase, getSimpleD1, verifyPassword,
} from '@/db/simple-service';

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });

  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  const body = await request.json().catch(() => null) as { currentPassword?: string; newPassword?: string } | null;
  const currentPassword = body?.currentPassword ?? '';
  const newPassword = body?.newPassword ?? '';
  const passwordIssue = validateNewPassword(newPassword, user.loginId);
  if (!currentPassword || passwordIssue) {
    return NextResponse.json({ error: passwordIssue ?? '현재 비밀번호를 입력해 주세요.' }, { status: 400 });
  }

  await ensureSimpleDatabase();
  const row = await getSimpleD1().prepare('SELECT password_hash, password_salt FROM fms_users WHERE id = ?')
    .bind(user.id).first<{ password_hash: string; password_salt: string }>();
  if (!row || !(await verifyPassword(currentPassword, row.password_salt, row.password_hash))) {
    return NextResponse.json({ error: '현재 비밀번호가 올바르지 않습니다.' }, { status: 401 });
  }
  if (await verifyPassword(newPassword, row.password_salt, row.password_hash)) {
    return NextResponse.json({ error: '현재 비밀번호와 다른 새 비밀번호를 입력해 주세요.' }, { status: 400 });
  }

  const credentials = await createPassword(newPassword);
  await getSimpleD1().prepare(`UPDATE fms_users
    SET password_hash = ?, password_salt = ?, must_change_password = 0, updated_at = ? WHERE id = ?`)
    .bind(credentials.hash, credentials.salt, new Date().toISOString(), user.id).run();
  const session = await replaceAppSessions(user.id);
  const redirectTo = user.role === 'OWNER' ? '/owner' : '/today';
  const response = NextResponse.json({ redirectTo });
  response.cookies.set(SESSION_COOKIE, session.token, appSessionCookieOptions(session.expires));
  return response;
}
