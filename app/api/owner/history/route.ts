import { NextResponse } from 'next/server';
import { getCurrentAppUser } from '@/app/lib/session';
import { ensureSimpleDatabase, getSimpleD1, koreanDate, koreanTime } from '@/db/simple-service';

export async function GET() {
  const owner = await getCurrentAppUser();
  if (!owner) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  if (owner.role !== 'OWNER') return NextResponse.json({ error: 'OWNER 권한이 필요합니다.' }, { status: 403 });
  if (owner.mustChangePassword) return NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.' }, { status: 403 });
  await ensureSimpleDatabase();
  const rows = await getSimpleD1().prepare(`SELECT h.id, h.status_date, h.status, h.site_name, h.expected_end_time, h.created_at,
    u.id AS user_id, u.name, u.company_id, c.name AS company_name, changer.name AS changed_by
    FROM daily_status_history h JOIN fms_users u ON u.id = h.user_id JOIN fms_companies c ON c.id = u.company_id
    JOIN fms_users changer ON changer.id = h.changed_by_user_id ORDER BY datetime(h.created_at) DESC, h.id DESC LIMIT 300`).all<Record<string, unknown>>();
  return NextResponse.json({ date: koreanDate(), history: rows.results.map((row) => ({
    id: Number(row.id), userId: Number(row.user_id), name: String(row.name), companyId: Number(row.company_id), companyName: String(row.company_name),
    date: String(row.status_date), time: koreanTime(new Date(String(row.created_at))), status: String(row.status),
    siteName: row.site_name ? String(row.site_name) : null, expectedEndTime: row.expected_end_time ? String(row.expected_end_time) : null,
    changedBy: String(row.changed_by),
  })) });
}
