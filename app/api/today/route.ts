import { NextResponse } from 'next/server';
import { normalizeStatusInput, STATUS_LABELS } from '@/app/lib/fms-domain';
import { validateMutationRequest } from '@/app/lib/request-security';
import { getCurrentAppUser } from '@/app/lib/session';
import {
  ensureSimpleDatabase, getSimpleD1, koreanDate, koreanDateLabel, koreanTime,
  type DailyStatusCode,
} from '@/db/simple-service';

function statusPayload(row: Record<string, unknown> | null) {
  const code = row ? String(row.status) as DailyStatusCode : 'UNREGISTERED';
  const expectedEndTime = row?.expected_end_time ? String(row.expected_end_time) : null;
  return {
    code,
    label: STATUS_LABELS[code],
    siteName: row?.site_name ? String(row.site_name) : null,
    expectedEndTime,
    updatedTime: row?.updated_at ? koreanTime(new Date(String(row.updated_at))) : null,
    overdue: code === 'OUTSIDE' && Boolean(expectedEndTime) && koreanTime() > expectedEndTime!,
  };
}

export async function GET() {
  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (user.role !== 'EMPLOYEE') return NextResponse.json({ error: '직원 전용 화면입니다.' }, { status: 403 });
  if (user.mustChangePassword) return NextResponse.json({ error: '비밀번호 변경이 필요합니다.', code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 });
  await ensureSimpleDatabase();
  const row = await getSimpleD1().prepare('SELECT * FROM daily_statuses WHERE user_id = ? AND status_date = ?')
    .bind(user.id, koreanDate()).first<Record<string, unknown>>();
  return NextResponse.json({ user, dateLabel: koreanDateLabel(), status: statusPayload(row) });
}

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (user.role !== 'EMPLOYEE') return NextResponse.json({ error: '직원 전용 기능입니다.' }, { status: 403 });
  if (user.mustChangePassword) return NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.', code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 });

  const body = await request.json().catch(() => null) as { status?: string; siteName?: string; expectedEndTime?: string } | null;
  const normalized = normalizeStatusInput(body ?? {});
  if (!normalized.ok || normalized.value.status === 'UNREGISTERED') {
    return NextResponse.json({ error: normalized.ok ? '상태를 다시 선택해 주세요.' : normalized.error }, { status: 400 });
  }

  await ensureSimpleDatabase();
  const date = koreanDate();
  const now = new Date().toISOString();
  const { status, siteName, expectedEndTime } = normalized.value;
  const db = getSimpleD1();
  await db.batch([
    db.prepare(`INSERT INTO daily_statuses (user_id, status_date, status, site_name, expected_end_time, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, status_date) DO UPDATE SET
      status = excluded.status, site_name = excluded.site_name,
      expected_end_time = excluded.expected_end_time, updated_at = excluded.updated_at`)
      .bind(user.id, date, status, siteName, expectedEndTime, now),
    db.prepare(`INSERT INTO daily_status_history
      (user_id, status_date, status, site_name, expected_end_time, changed_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(user.id, date, status, siteName, expectedEndTime, user.id, now),
  ]);
  const row = await db.prepare('SELECT * FROM daily_statuses WHERE user_id = ? AND status_date = ?')
    .bind(user.id, date).first<Record<string, unknown>>();
  return NextResponse.json({ status: statusPayload(row) });
}
