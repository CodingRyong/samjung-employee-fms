import { NextResponse } from 'next/server';
import { getCurrentAppUser } from '@/app/lib/session';
import { ensureSimpleDatabase, getSimpleD1, koreanDate, koreanDateLabel, koreanTime, type DailyStatusCode } from '@/db/simple-service';

const labels: Record<DailyStatusCode | 'UNREGISTERED', string> = {
  WORK: '출근 중', OUTSIDE: '외근 중', LEAVE: '휴가', UNREGISTERED: '미등록',
};

function statusPayload(row: Record<string, unknown> | null) {
  const code = row ? String(row.status) as DailyStatusCode : 'UNREGISTERED';
  const expectedEndTime = row?.expected_end_time ? String(row.expected_end_time) : null;
  return {
    code, label: labels[code], siteName: row?.site_name ? String(row.site_name) : null, expectedEndTime,
    updatedTime: row?.updated_at ? koreanTime(new Date(String(row.updated_at))) : null,
    overdue: code === 'OUTSIDE' && Boolean(expectedEndTime) && koreanTime() > expectedEndTime!,
  };
}

export async function GET() {
  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (user.role !== 'EMPLOYEE') return NextResponse.json({ error: '직원 전용 화면입니다.' }, { status: 403 });
  await ensureSimpleDatabase();
  const row = await getSimpleD1().prepare('SELECT * FROM daily_statuses WHERE user_id = ? AND status_date = ?')
    .bind(user.id, koreanDate()).first<Record<string, unknown>>();
  return NextResponse.json({ user, dateLabel: koreanDateLabel(), status: statusPayload(row) });
}

export async function POST(request: Request) {
  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (user.role !== 'EMPLOYEE') return NextResponse.json({ error: '직원 전용 기능입니다.' }, { status: 403 });
  const body = await request.json() as { status?: DailyStatusCode; siteName?: string; expectedEndTime?: string };
  if (!['WORK', 'OUTSIDE', 'LEAVE'].includes(body.status ?? '')) return NextResponse.json({ error: '상태를 다시 선택해 주세요.' }, { status: 400 });
  const status = body.status as DailyStatusCode;
  const siteName = status === 'OUTSIDE' ? body.siteName?.trim().slice(0, 80) ?? '' : '';
  const expectedEndTime = status === 'OUTSIDE' ? body.expectedEndTime?.trim() ?? '' : '';
  if (status === 'OUTSIDE' && (!siteName || !/^([01]\d|2[0-3]):[0-5]\d$/.test(expectedEndTime))) {
    return NextResponse.json({ error: '현장명과 예상 종료시간을 입력해 주세요.' }, { status: 400 });
  }
  await ensureSimpleDatabase();
  const now = new Date().toISOString();
  const date = koreanDate();
  const db = getSimpleD1();
  await db.batch([
    db.prepare(`INSERT INTO daily_statuses (user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, status_date) DO UPDATE SET
      status = excluded.status, site_name = excluded.site_name, expected_end_time = excluded.expected_end_time, updated_at = excluded.updated_at`)
      .bind(user.id, date, status, siteName || null, expectedEndTime || null, now),
    db.prepare(`INSERT INTO daily_status_history
      (user_id, status_date, status, site_name, expected_end_time, changed_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(user.id, date, status, siteName || null, expectedEndTime || null, user.id, now),
  ]);
  const row = await db.prepare('SELECT * FROM daily_statuses WHERE user_id = ? AND status_date = ?')
    .bind(user.id, date).first<Record<string, unknown>>();
  return NextResponse.json({ status: statusPayload(row) });
}
