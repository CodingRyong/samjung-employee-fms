import { NextResponse } from 'next/server';
import { getCurrentAppUser } from '@/app/lib/session';
import { ensureSimpleDatabase, getSimpleD1, koreanDate, koreanDateLabel, koreanTime } from '@/db/simple-service';

export async function GET() {
  const owner = await getCurrentAppUser();
  if (!owner) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (owner.role !== 'OWNER') return NextResponse.json({ error: 'OWNER 권한이 필요합니다.' }, { status: 403 });
  if (owner.mustChangePassword) return NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.' }, { status: 403 });
  await ensureSimpleDatabase();
  const today = koreanDate();
  const rows = await getSimpleD1().prepare(`SELECT u.id, u.name, u.login_id, u.company_id, c.name AS company_name,
    ds.status, ds.site_name, ds.expected_end_time, ds.updated_at
    FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
    LEFT JOIN daily_statuses ds ON ds.user_id = u.id AND ds.status_date = ?
    WHERE u.role = 'EMPLOYEE' AND u.is_active = 1 AND u.deleted_at IS NULL ORDER BY c.id, u.name`).bind(today).all<Record<string, unknown>>();
  const currentTime = koreanTime();
  return NextResponse.json({
    date: today, dateLabel: koreanDateLabel(), refreshedAt: currentTime,
    employees: rows.results.map((row) => ({
      id: Number(row.id), name: String(row.name), loginId: String(row.login_id), companyId: Number(row.company_id),
      companyName: String(row.company_name), status: row.status ? String(row.status) : 'UNREGISTERED',
      siteName: row.site_name ? String(row.site_name) : null,
      expectedEndTime: row.expected_end_time ? String(row.expected_end_time) : null,
      updatedTime: row.updated_at ? koreanTime(new Date(String(row.updated_at))) : null,
      overdue: String(row.status) === 'OUTSIDE' && Boolean(row.expected_end_time) && currentTime > String(row.expected_end_time),
    })),
  });
}
