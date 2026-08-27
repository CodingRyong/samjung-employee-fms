import { NextResponse } from 'next/server';
import { validateMutationRequest } from '@/app/lib/request-security';
import { deleteCurrentSession, SESSION_COOKIE } from '@/app/lib/session';

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request, { requireJson: false });
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  await deleteCurrentSession();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
  return response;
}
