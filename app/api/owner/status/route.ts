import { NextResponse } from 'next/server';
import { normalizeStatusInput } from '@/app/lib/fms-domain';
import { validateMutationRequest } from '@/app/lib/request-security';
import { getCurrentAppUser } from '@/app/lib/session';
import { ensureSimpleDatabase, getSimpleD1, koreanDate } from '@/db/simple-service';

export async function POST(request: Request) {
  const requestIssue = validateMutationRequest(request);
  if (requestIssue) return NextResponse.json({ error: requestIssue.error }, { status: requestIssue.status });
  const owner = await getCurrentAppUser();
  if (!owner) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (owner.role !== 'OWNER') return NextResponse.json({ error: 'OWNER 권한이 필요합니다.' }, { status: 403 });
  if (owner.mustChangePassword) return NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.' }, { status: 403 });

  const body = await request.json().catch(() => null) as { userId?: number; status?: string; siteName?: string; expectedEndTime?: string } | null;
  const userId = Number(body?.userId);
  const normalized = normalizeStatusInput(body ?? {}, true);
  if (!Number.isInteger(userId) || !normalized.ok) {
    return NextResponse.json({ error: normalized.ok ? '직원을 확인해 주세요.' : normalized.error }, { status: 400 });
  }

  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const target = await db.prepare("SELECT id FROM fms_users WHERE id = ? AND role = 'EMPLOYEE' AND is_active = 1 AND deleted_at IS NULL")
    .bind(userId).first();
  if (!target) return NextResponse.json({ error: '사용 중인 직원을 찾지 못했습니다.' }, { status: 404 });

  const date = koreanDate();
  const now = new Date().toISOString();
  const { status, siteName, expectedEndTime } = normalized.value;
  if (status === 'UNREGISTERED') {
    await db.batch([
      db.prepare('DELETE FROM daily_statuses WHERE user_id = ? AND status_date = ?').bind(userId, date),
      db.prepare(`INSERT INTO daily_status_history
        (user_id, status_date, status, site_name, expected_end_time, changed_by_user_id, created_at)
        VALUES (?, ?, 'UNREGISTERED', NULL, NULL, ?, ?)`)
        .bind(userId, date, owner.id, now),
    ]);
  } else {
    await db.batch([
      db.prepare(`INSERT INTO daily_statuses (user_id, status_date, status, site_name, expected_end_time, updated_at)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, status_date) DO UPDATE SET status = excluded.status,
        site_name = excluded.site_name, expected_end_time = excluded.expected_end_time, updated_at = excluded.updated_at`)
        .bind(userId, date, status, siteName, expectedEndTime, now),
      db.prepare(`INSERT INTO daily_status_history
        (user_id, status_date, status, site_name, expected_end_time, changed_by_user_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(userId, date, status, siteName, expectedEndTime, owner.id, now),
    ]);
  }
  return NextResponse.json({ ok: true });
}
