import { NextResponse } from 'next/server';
import { getCurrentAppUser } from '@/app/lib/session';
import { listOwnerDashboard, operationErrorResponse } from '@/db/fms-operations';

export async function GET() {
  const owner = await getCurrentAppUser();
  if (!owner) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (owner.role !== 'OWNER') return NextResponse.json({ error: 'OWNER 권한이 필요합니다.' }, { status: 403 });
  if (owner.mustChangePassword) return NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.' }, { status: 403 });
  try {
    return NextResponse.json(await listOwnerDashboard(owner));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
