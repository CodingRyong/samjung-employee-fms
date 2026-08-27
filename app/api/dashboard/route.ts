import { NextResponse } from 'next/server';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { employeeDto, ensureDatabase, getD1, getOrCreateEmployee, koreanWorkDate } from '@/db/service';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  await ensureDatabase();
  const current = await getOrCreateEmployee(user);
  const db = getD1();
  const workDate = koreanWorkDate();
  const employeeRows = await db.prepare(`SELECT e.*, c.name AS company_name, t.name AS current_task_name, s.name AS current_site_name
    FROM employees e JOIN companies c ON c.id = e.company_id
    LEFT JOIN tasks t ON t.id = e.current_task_id LEFT JOIN work_sites s ON s.id = e.current_site_id
    ORDER BY e.updated_at DESC, e.id ASC`).all<Record<string, unknown>>();
  const currentRow = await db.prepare(`SELECT e.*, c.name AS company_name, t.name AS current_task_name, s.name AS current_site_name
    FROM employees e JOIN companies c ON c.id = e.company_id
    LEFT JOIN tasks t ON t.id = e.current_task_id LEFT JOIN work_sites s ON s.id = e.current_site_id WHERE e.id = ?`)
    .bind(Number(current.id)).first<Record<string, unknown>>();
  const attendance = await db.prepare('SELECT work_date, clock_in_at, clock_out_at, site_work_minutes, outside_work_minutes FROM attendance_records WHERE employee_id = ? AND work_date = ?')
    .bind(Number(current.id), workDate).first<Record<string, unknown>>();
  const attendanceCount = await db.prepare('SELECT COUNT(*) AS count FROM attendance_records WHERE work_date = ?').bind(workDate).first<{ count: number }>();
  const siteRows = await db.prepare(`SELECT s.*, c.name AS customer_name, e.name AS manager_name,
    (SELECT GROUP_CONCAT(e2.name, ', ') FROM schedules sc JOIN employees e2 ON e2.id = sc.employee_id WHERE sc.site_id = s.id AND sc.start_at LIKE ?) AS assignees
    FROM work_sites s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN employees e ON e.id = s.manager_id
    WHERE s.visit_start_at LIKE ? ORDER BY s.visit_start_at ASC`).bind(`${workDate}%`, `${workDate}%`).all<Record<string, unknown>>();
  const taskRows = await db.prepare(`SELECT t.*, e.name AS assignee_name, s.name AS site_name, c.name AS customer_name
    FROM tasks t LEFT JOIN employees e ON e.id = t.assignee_id LEFT JOIN work_sites s ON s.id = t.site_id LEFT JOIN customers c ON c.id = t.customer_id
    WHERE t.status != '완료' ORDER BY CASE t.priority WHEN '긴급' THEN 0 WHEN '높음' THEN 1 ELSE 2 END, t.due_date ASC LIMIT 12`).all<Record<string, unknown>>();
  const scheduleRows = await db.prepare(`SELECT sc.*, s.name AS site_name, t.name AS task_name
    FROM schedules sc LEFT JOIN work_sites s ON s.id = sc.site_id LEFT JOIN tasks t ON t.id = sc.task_id
    WHERE sc.employee_id = ? AND sc.start_at LIKE ? ORDER BY sc.start_at ASC`).bind(Number(current.id), `${workDate}%`).all<Record<string, unknown>>();
  const attendanceRows = String(currentRow!.access_role) === 'ADMIN'
    ? await db.prepare(`SELECT a.work_date, a.clock_in_at, a.clock_out_at, e.name, e.department, e.grade, c.name AS company_name
        FROM attendance_records a JOIN employees e ON e.id = a.employee_id JOIN companies c ON c.id = e.company_id
        WHERE a.work_date = ? ORDER BY a.clock_in_at DESC LIMIT 30`).bind(workDate).all<Record<string, unknown>>()
    : { results: [] as Record<string, unknown>[] };

  return NextResponse.json({
    currentUser: { displayName: user.displayName, email: user.email },
    currentEmployee: employeeDto(currentRow!),
    employees: employeeRows.results.map(employeeDto),
    attendance: attendance ? {
      workDate, clockInAt: String(attendance.clock_in_at), clockOutAt: attendance.clock_out_at ? String(attendance.clock_out_at) : null,
      siteWorkMinutes: Number(attendance.site_work_minutes ?? 0), outsideWorkMinutes: Number(attendance.outside_work_minutes ?? 0),
    } : null,
    attendanceCount: Number(attendanceCount?.count ?? 0),
    sites: siteRows.results.map((row) => ({
      id: Number(row.id), name: String(row.name), address: String(row.address), companyId: Number(row.manager_id) <= 3 ? 1 : Number(row.manager_id) <= 6 ? 2 : 3,
      customer: String(row.customer_name ?? ''), manager: String(row.manager_name ?? '미정'), workType: String(row.work_type),
      startAt: String(row.visit_start_at), endAt: String(row.visit_end_at), status: String(row.status), progress: Number(row.progress), assignees: String(row.assignees ?? row.manager_name ?? '미정'),
    })),
    tasks: taskRows.results.map((row) => ({
      id: Number(row.id), name: String(row.name), category: String(row.category), taskType: String(row.task_type), assignee: String(row.assignee_name ?? '미정'),
      companyId: Number(row.assignee_id) <= 3 ? 1 : Number(row.assignee_id) <= 6 ? 2 : 3, site: row.site_name ? String(row.site_name) : null,
      customer: row.customer_name ? String(row.customer_name) : null, startDate: String(row.start_date), dueDate: String(row.due_date),
      priority: String(row.priority), status: String(row.status), progress: Number(row.progress), instruction: String(row.instruction),
    })),
    schedules: scheduleRows.results.map((row) => ({ id: Number(row.id), title: String(row.title), type: String(row.schedule_type), startAt: String(row.start_at), endAt: String(row.end_at), site: row.site_name ? String(row.site_name) : null, task: row.task_name ? String(row.task_name) : null, status: String(row.status) })),
    attendanceRecords: attendanceRows.results.map((row) => ({ name: String(row.name), department: String(row.department), grade: String(row.grade), company: String(row.company_name), clockInAt: String(row.clock_in_at), clockOutAt: row.clock_out_at ? String(row.clock_out_at) : null })),
  });
}
