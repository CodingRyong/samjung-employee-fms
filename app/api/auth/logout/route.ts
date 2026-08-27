import { NextResponse } from 'next/server';
import { deleteCurrentSession, SESSION_COOKIE } from '@/app/lib/session';

export async function POST() {
  await deleteCurrentSession();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
  return response;
}
