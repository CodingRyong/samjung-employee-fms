import { NextResponse } from 'next/server';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { ensureDatabase, getD1, getOrCreateEmployee, koreanWorkDate } from '@/db/service';

const leaveTypes = new Set(['연차', '오전반차', '오후반차', '시간차', '병가', '대체휴무']);

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: '직원 로그인이 필요합니다.' }, { status: 401 });
  const body = await request.json() as { leaveType?: string; startAt?: string; endAt?: string; minutes?: number; reason?: string };
  const leaveType = body.leaveType ?? '';
  const minutes = Number(body.minutes);
  if (!leaveTypes.has(leaveType) || !body.startAt || !body.endAt || !Number.isInteger(minutes) || minutes <= 0) return NextResponse.json({ error: '휴가 종류와 기간을 확인해 주세요.' }, { status: 400 });
  await ensureDatabase();
  const employee = await getOrCreateEmployee(user);
  const remaining = Number(employee.annual_leave_minutes ?? 7200) - Number(employee.used_leave_minutes ?? 0) - Number(employee.scheduled_leave_minutes ?? 0);
  if (!['병가', '대체휴무'].includes(leaveType) && remaining < minutes) return NextResponse.json({ error: '잔여 휴가가 부족합니다.' }, { status: 400 });
  const now = new Date().toISOString();
  await getD1().prepare(`INSERT INTO leave_requests (employee_id, leave_type, start_at, end_at, minutes, reason, approval_status, created_at) VALUES (?, ?, ?, ?, ?, ?, '대기', ?)`)
    .bind(Number(employee.id), leaveType, body.startAt, body.endAt, minutes, body.reason?.trim().slice(0, 160) ?? '', now).run();
  return NextResponse.json({ message: '휴가 신청이 등록되었습니다. 관리자 승인 후 잔여 휴가에 반영됩니다.' });
}

export async function PATCH(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  await ensureDatabase();
  const reviewer = await getOrCreateEmployee(user);
  if (!['MANAGER', 'ADMIN'].includes(String(reviewer.access_role).toUpperCase())) return NextResponse.json({ error: '승인 권한이 없습니다.' }, { status: 403 });
  const body = await request.json() as { requestId?: number; decision?: '승인' | '반려'; comment?: string };
  const requestId = Number(body.requestId);
  if (!requestId || !['승인', '반려'].includes(body.decision ?? '')) return NextResponse.json({ error: '처리할 신청과 결정을 확인해 주세요.' }, { status: 400 });
  const db = getD1();
  const leave = await db.prepare("SELECT * FROM leave_requests WHERE id = ? AND approval_status = '대기'").bind(requestId).first<Record<string, unknown>>();
  if (!leave) return NextResponse.json({ error: '이미 처리되었거나 없는 신청입니다.' }, { status: 404 });
  const now = new Date().toISOString();
  const statements = [db.prepare('UPDATE leave_requests SET approval_status = ?, manager_comment = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').bind(body.decision, body.comment?.trim().slice(0, 160) ?? '', Number(reviewer.id), now, requestId)];
  if (body.decision === '승인' && !['병가', '대체휴무'].includes(String(leave.leave_type))) statements.push(db.prepare('UPDATE employees SET scheduled_leave_minutes = scheduled_leave_minutes + ?, updated_at = ? WHERE id = ?').bind(Number(leave.minutes), now, Number(leave.employee_id)));
  const today = koreanWorkDate();
  if (body.decision === '승인' && String(leave.start_at).slice(0, 10) <= today && String(leave.end_at).slice(0, 10) >= today) statements.push(db.prepare("UPDATE employees SET status = '휴가/휴무', status_detail = ?, updated_at = ? WHERE id = ?").bind(String(leave.leave_type), now, Number(leave.employee_id)));
  await db.batch(statements);
  return NextResponse.json({ message: `휴가 신청을 ${body.decision}했습니다.` });
}
