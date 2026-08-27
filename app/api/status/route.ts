import { NextResponse } from 'next/server';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { employeeDto, ensureDatabase, getD1, getOrCreateEmployee } from '@/db/service';

const allowedStatuses = new Set(['근무중', '업무수행중', '현장업무', '외근/출장', '회의/교육', '대기중', '휴가/휴무', '퇴근']);

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: '직원 로그인이 필요합니다.' }, { status: 401 });
  const body = await request.json() as { status?: string; detail?: string; taskId?: number | null; siteId?: number | null; expectedEndAt?: string | null };
  const status = body.status?.trim() ?? '';
  const detail = body.detail?.trim().slice(0, 160) ?? '';
  if (!allowedStatuses.has(status)) return NextResponse.json({ error: '정해진 8개 상태 중에서 선택해 주세요.' }, { status: 400 });
  if (['업무수행중', '현장업무', '외근/출장', '회의/교육'].includes(status) && !detail) return NextResponse.json({ error: '현재 업무 또는 장소를 입력해 주세요.' }, { status: 400 });

  await ensureDatabase();
  const employee = await getOrCreateEmployee(user);
  const employeeId = Number(employee.id);
  const now = new Date().toISOString();
  const taskId = status === '업무수행중' ? body.taskId ?? null : null;
  const siteId = status === '현장업무' ? body.siteId ?? null : null;
  const db = getD1();
  await db.batch([
    db.prepare('UPDATE status_history SET ended_at = ? WHERE employee_id = ? AND ended_at IS NULL').bind(now, employeeId),
    db.prepare(`UPDATE employees SET status = ?, status_detail = ?, current_task_id = ?, current_site_id = ?, expected_end_at = ?, updated_at = ? WHERE id = ?`)
      .bind(status, detail, taskId, siteId, body.expectedEndAt ?? null, now, employeeId),
    db.prepare(`INSERT INTO status_history (employee_id, status, detail, task_id, site_id, started_at, expected_end_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(employeeId, status, detail, taskId, siteId, now, body.expectedEndAt ?? null),
  ]);
  const updated = await db.prepare(`SELECT e.*, c.name AS company_name, t.name AS current_task_name, s.name AS current_site_name
    FROM employees e JOIN companies c ON c.id = e.company_id LEFT JOIN tasks t ON t.id = e.current_task_id
    LEFT JOIN work_sites s ON s.id = e.current_site_id WHERE e.id = ?`).bind(employeeId).first<Record<string, unknown>>();
  return NextResponse.json({ employee: employeeDto(updated!), message: `${status} 상태로 변경되었습니다.` });
}
