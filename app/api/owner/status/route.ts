import { NextResponse } from 'next/server';
import { getCurrentAppUser } from '@/app/lib/session';
import { ensureSimpleDatabase, getSimpleD1, koreanDate, type DailyStatusCode } from '@/db/simple-service';

export async function POST(request: Request) {
  const owner = await getCurrentAppUser();
  if (!owner) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (owner.role !== 'OWNER') return NextResponse.json({ error: 'OWNER 권한이 필요합니다.' }, { status: 403 });
  const body = await request.json() as { userId?: number; status?: DailyStatusCode; siteName?: string; expectedEndTime?: string };
  const userId = Number(body.userId);
  if (!Number.isInteger(userId) || !['WORK', 'OUTSIDE', 'LEAVE'].includes(body.status ?? '')) return NextResponse.json({ error: '직원과 상태를 확인해 주세요.' }, { status: 400 });
  const status = body.status as DailyStatusCode;
  const siteName = status === 'OUTSIDE' ? body.siteName?.trim().slice(0, 80) ?? '' : '';
  const expectedEndTime = status === 'OUTSIDE' ? body.expectedEndTime?.trim() ?? '' : '';
  if (status === 'OUTSIDE' && (!siteName || !/^([01]\d|2[0-3]):[0-5]\d$/.test(expectedEndTime))) return NextResponse.json({ error: '외근 현장과 종료시간을 입력해 주세요.' }, { status: 400 });
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const target = await db.prepare("SELECT id FROM fms_users WHERE id = ? AND role = 'EMPLOYEE' AND is_active = 1 AND deleted_at IS NULL").bind(userId).first();
  if (!target) return NextResponse.json({ error: '사용 중인 직원을 찾지 못했습니다.' }, { status: 404 });
  const now = new Date().toISOString();
  const date = koreanDate();
  await db.batch([
    db.prepare(`INSERT INTO daily_statuses (user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, status_date) DO UPDATE SET status = excluded.status,
      site_name = excluded.site_name, expected_end_time = excluded.expected_end_time, updated_at = excluded.updated_at`)
      .bind(userId, date, status, siteName || null, expectedEndTime || null, now),
    db.prepare(`INSERT INTO daily_status_history
      (user_id, status_date, status, site_name, expected_end_time, changed_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(userId, date, status, siteName || null, expectedEndTime || null, owner.id, now),
  ]);
  return NextResponse.json({ ok: true });
}
