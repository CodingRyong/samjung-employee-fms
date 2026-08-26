import { NextResponse } from 'next/server';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { ensureDatabase, getD1, getOrCreateEmployee, koreanWorkDate } from '@/db/service';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: '직원 로그인이 필요합니다.' }, { status: 401 });
  const { action } = await request.json() as { action?: 'clockIn' | 'clockOut' };
  if (action !== 'clockIn' && action !== 'clockOut') return NextResponse.json({ error: '올바른 출퇴근 동작이 아닙니다.' }, { status: 400 });
  await ensureDatabase();
  const employee = await getOrCreateEmployee(user);
  const employeeId = Number(employee.id);
  const db = getD1();
  const workDate = koreanWorkDate();
  const now = new Date().toISOString();
  const record = await db.prepare('SELECT * FROM attendance_records WHERE employee_id = ? AND work_date = ?').bind(employeeId, workDate).first<Record<string, unknown>>();
  if (action === 'clockIn') {
    if (record) return NextResponse.json({ error: '오늘 출근 기록이 이미 있습니다.' }, { status: 409 });
    await db.batch([
      db.prepare('INSERT INTO attendance_records (employee_id, work_date, clock_in_at) VALUES (?, ?, ?)').bind(employeeId, workDate, now),
      db.prepare("UPDATE status_history SET ended_at = ? WHERE employee_id = ? AND ended_at IS NULL").bind(now, employeeId),
      db.prepare("UPDATE employees SET status = '근무중', status_detail = '출근', current_task_id = NULL, current_site_id = NULL, updated_at = ? WHERE id = ?").bind(now, employeeId),
      db.prepare("INSERT INTO status_history (employee_id, status, detail, started_at) VALUES (?, '근무중', '출근', ?)").bind(employeeId, now),
    ]);
  } else {
    if (!record) return NextResponse.json({ error: '먼저 출근하기를 눌러 주세요.' }, { status: 409 });
    if (record.clock_out_at) return NextResponse.json({ error: '오늘 퇴근 기록이 이미 있습니다.' }, { status: 409 });
    await db.batch([
      db.prepare('UPDATE attendance_records SET clock_out_at = ? WHERE employee_id = ? AND work_date = ?').bind(now, employeeId, workDate),
      db.prepare('UPDATE status_history SET ended_at = ? WHERE employee_id = ? AND ended_at IS NULL').bind(now, employeeId),
      db.prepare("UPDATE employees SET status = '퇴근', status_detail = '퇴근 완료', current_task_id = NULL, current_site_id = NULL, expected_end_at = NULL, updated_at = ? WHERE id = ?").bind(now, employeeId),
      db.prepare("INSERT INTO status_history (employee_id, status, detail, started_at) VALUES (?, '퇴근', '퇴근 완료', ?)").bind(employeeId, now),
    ]);
  }
  const updated = await db.prepare('SELECT work_date, clock_in_at, clock_out_at, site_work_minutes, outside_work_minutes FROM attendance_records WHERE employee_id = ? AND work_date = ?').bind(employeeId, workDate).first<Record<string, unknown>>();
  return NextResponse.json({ attendance: { workDate, clockInAt: String(updated!.clock_in_at), clockOutAt: updated!.clock_out_at ? String(updated!.clock_out_at) : null, siteWorkMinutes: Number(updated!.site_work_minutes ?? 0), outsideWorkMinutes: Number(updated!.outside_work_minutes ?? 0) }, message: action === 'clockIn' ? '출근 시간이 기록되었습니다.' : '퇴근 시간이 기록되었습니다.' });
}
