import { env } from 'cloudflare:workers';
import type { ChatGPTUser } from '@/app/chatgpt-auth';

const companyRows = [[1, '삼정건설이엔지'], [2, '삼정이엔씨건축사사무소'], [3, '삼정이엔엠']] as const;

const demoEmployees = [
  [1, '김도윤', '현장운영팀', '차장', '현장소장', 1, '현장업무', '화성 동탄 물류센터', 1, 'MANAGER', 7200, 1680],
  [2, '정하늘', '안전관리팀', '대리', '안전관리', 1, '외근/출장', '평택 자재검수', null, 'EMPLOYEE', 7200, 960],
  [3, '강민호', '공사관리팀', '과장', '공사관리', 1, '대기중', '업무 배정 가능', null, 'EMPLOYEE', 7200, 1440],
  [4, '이서연', '건축설계팀', '책임', '건축사', 2, '업무수행중', '시청사 실시설계 검토', 3, 'MANAGER', 7200, 3120],
  [5, '최유진', '건축설계팀', '대리', '설계담당', 2, '회의/교육', '구조 협력사 주간회의', null, 'EMPLOYEE', 7200, 1440],
  [6, '윤지수', '인허가팀', '과장', '인허가담당', 2, '근무중', '인허가 도서 작성', 4, 'EMPLOYEE', 7680, 2400],
  [7, '박준호', '공무팀', '과장', '공무담당', 3, '휴가/휴무', '연차', null, 'EMPLOYEE', 7200, 3360],
  [8, '한민재', '경영지원팀', '대리', '경영지원', 3, '근무중', '8월 자금집행 보고서', 5, 'MANAGER', 7200, 1920],
  [9, '오수빈', '사업관리팀', '주임', '사업관리', 3, '업무수행중', 'FMS 운영안 작성', 6, 'EMPLOYEE', 7200, 1200],
  [10, '서지훈', '영업팀', '부장', '영업관리', 3, '외근/출장', '신규 고객사 미팅', null, 'MANAGER', 7200, 1920],
  [11, '임채원', '현장운영팀', '사원', '현장지원', 1, '퇴근', '전일 업무 완료', null, 'EMPLOYEE', 7200, 480],
  [12, '문태성', '건축설계팀', '사원', '설계지원', 2, '대기중', '업무 배정 가능', null, 'EMPLOYEE', 7200, 960],
] as const;

export function getD1(): D1Database {
  if (!env.DB) throw new Error('D1 binding DB is unavailable');
  return env.DB;
}

export function koreanWorkDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

async function addMissingColumn(table: string, column: string, definition: string) {
  const db = getD1();
  const info = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  if (!info.results.some((row) => row.name === column)) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
}

export async function ensureDatabase() {
  const db = getD1();
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT, auth_user_id TEXT UNIQUE, email TEXT, name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT '미지정', grade TEXT NOT NULL DEFAULT '사원', role TEXT NOT NULL,
      access_role TEXT NOT NULL DEFAULT 'EMPLOYEE', company_id INTEGER NOT NULL REFERENCES companies(id),
      status TEXT NOT NULL DEFAULT '대기중', status_detail TEXT NOT NULL DEFAULT '', current_task_id INTEGER,
      current_site_id INTEGER, expected_end_at TEXT, annual_leave_minutes INTEGER NOT NULL DEFAULT 7200,
      used_leave_minutes INTEGER NOT NULL DEFAULT 0, scheduled_leave_minutes INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL, joined_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact_name TEXT, contact_phone TEXT, created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS work_sites (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, address TEXT NOT NULL, customer_id INTEGER,
      manager_id INTEGER, work_type TEXT NOT NULL, visit_start_at TEXT, visit_end_at TEXT,
      status TEXT NOT NULL DEFAULT '예정', progress INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL, task_type TEXT NOT NULL,
      assignee_id INTEGER, site_id INTEGER, customer_id INTEGER, start_date TEXT NOT NULL, due_date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT '보통', status TEXT NOT NULL DEFAULT '예정', progress INTEGER NOT NULL DEFAULT 0,
      instruction TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, schedule_type TEXT NOT NULL, employee_id INTEGER,
      site_id INTEGER, task_id INTEGER, start_at TEXT NOT NULL, end_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT '예정', created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS attendance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, work_date TEXT NOT NULL,
      clock_in_at TEXT NOT NULL, clock_out_at TEXT, site_work_minutes INTEGER NOT NULL DEFAULT 0,
      outside_work_minutes INTEGER NOT NULL DEFAULT 0, UNIQUE(employee_id, work_date)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, leave_type TEXT NOT NULL,
      start_at TEXT NOT NULL, end_at TEXT NOT NULL, minutes INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '',
      approval_status TEXT NOT NULL DEFAULT '대기', manager_comment TEXT NOT NULL DEFAULT '', reviewed_by INTEGER,
      reviewed_at TEXT, created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, status TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '', task_id INTEGER, site_id INTEGER, started_at TEXT NOT NULL,
      ended_at TEXT, expected_end_at TEXT
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL,
      file_name TEXT NOT NULL, object_key TEXT NOT NULL, content_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
      uploaded_by INTEGER NOT NULL, created_at TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_employees_company_status ON employees(company_id, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_tasks_due_status ON tasks(due_date, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_work_sites_status_visit ON work_sites(status, visit_start_at)'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_employee_date ON attendance_records(employee_id, work_date)'),
  ]);

  // Keep old local preview databases compatible while the generated migration handles fresh deployments.
  await addMissingColumn('employees', 'department', "TEXT NOT NULL DEFAULT '미지정'");
  await addMissingColumn('employees', 'grade', "TEXT NOT NULL DEFAULT '사원'");
  await addMissingColumn('employees', 'current_task_id', 'INTEGER');
  await addMissingColumn('employees', 'current_site_id', 'INTEGER');
  await addMissingColumn('employees', 'expected_end_at', 'TEXT');
  await addMissingColumn('employees', 'annual_leave_minutes', 'INTEGER NOT NULL DEFAULT 7200');
  await addMissingColumn('employees', 'used_leave_minutes', 'INTEGER NOT NULL DEFAULT 0');
  await addMissingColumn('employees', 'scheduled_leave_minutes', 'INTEGER NOT NULL DEFAULT 0');
  await addMissingColumn('attendance_records', 'site_work_minutes', 'INTEGER NOT NULL DEFAULT 0');
  await addMissingColumn('attendance_records', 'outside_work_minutes', 'INTEGER NOT NULL DEFAULT 0');
  await addMissingColumn('leave_requests', 'leave_type', "TEXT NOT NULL DEFAULT '연차'");
  await addMissingColumn('leave_requests', 'start_at', "TEXT NOT NULL DEFAULT ''");
  await addMissingColumn('leave_requests', 'end_at', "TEXT NOT NULL DEFAULT ''");
  await addMissingColumn('leave_requests', 'minutes', 'INTEGER NOT NULL DEFAULT 0');
  await addMissingColumn('leave_requests', 'manager_comment', "TEXT NOT NULL DEFAULT ''");
  await addMissingColumn('leave_requests', 'reviewed_by', 'INTEGER');
  await addMissingColumn('leave_requests', 'reviewed_at', 'TEXT');
  await addMissingColumn('status_history', 'task_id', 'INTEGER');
  await addMissingColumn('status_history', 'site_id', 'INTEGER');
  await addMissingColumn('status_history', 'started_at', 'TEXT');
  await addMissingColumn('status_history', 'ended_at', 'TEXT');
  await addMissingColumn('status_history', 'expected_end_at', 'TEXT');
  await db.batch([
    db.prepare('CREATE INDEX IF NOT EXISTS idx_leave_requests_approval ON leave_requests(approval_status, start_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_status_history_employee_started ON status_history(employee_id, started_at)'),
  ]);

  const now = new Date().toISOString();
  await db.batch(companyRows.map(([id, name]) => db.prepare('INSERT OR IGNORE INTO companies (id, name) VALUES (?, ?)').bind(id, name)));
  await db.batch(demoEmployees.map(([id, name, department, grade, role, companyId, status, detail, currentTaskId, accessRole, annual, used]) =>
    db.prepare(`INSERT OR IGNORE INTO employees
      (id, name, department, grade, role, company_id, status, status_detail, current_task_id, access_role,
       annual_leave_minutes, used_leave_minutes, scheduled_leave_minutes, updated_at, joined_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
      .bind(id, name, department, grade, role, companyId, status, detail, currentTaskId, accessRole, annual, used, now, now),
  ));
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO customers (id, name, contact_name, created_at) VALUES (1, '동탄로지스', '김현수', ?)").bind(now),
    db.prepare("INSERT OR IGNORE INTO customers (id, name, contact_name, created_at) VALUES (2, '평택테크', '박정우', ?)").bind(now),
    db.prepare("INSERT OR IGNORE INTO customers (id, name, contact_name, created_at) VALUES (3, '화성시청', '이은정', ?)").bind(now),
    db.prepare("INSERT OR IGNORE INTO customers (id, name, contact_name, created_at) VALUES (4, '세움디벨롭', '최원석', ?)").bind(now),
  ]);
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO work_sites VALUES (1, '화성 동탄 물류센터', '경기 화성시 동탄산단로 82', 1, 1, '시공·안전점검', '2026-08-26T00:00:00Z', '2026-08-26T08:00:00Z', '진행중', 68, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO work_sites VALUES (2, '평택 반도체 지원동', '경기 평택시 고덕중앙로 120', 2, 3, '자재검수', '2026-08-26T01:00:00Z', '2026-08-26T06:00:00Z', '진행중', 42, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO work_sites VALUES (3, '화성시청 별관 증축', '경기 화성시 남양읍 시청로 159', 3, 4, '설계협의', '2026-08-26T04:00:00Z', '2026-08-26T07:00:00Z', '예정', 24, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO work_sites VALUES (4, '용인 플랫폼시티 오피스', '경기 용인시 기흥구 플랫폼로 31', 4, 6, '인허가 협의', '2026-08-27T01:00:00Z', '2026-08-27T05:00:00Z', '예정', 12, ?, ?)").bind(now, now),
  ]);
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO tasks VALUES (1, '동탄 물류센터 주간 공정 점검', '현장운영', '점검', 1, 1, 1, '2026-08-24', '2026-08-26', '높음', '진행중', 75, '안전 체크리스트와 공정률을 함께 보고', 1, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO tasks VALUES (2, '평택 자재 반입 검수', '현장운영', '검수', 2, 2, 2, '2026-08-26', '2026-08-26', '높음', '진행중', 45, '규격서 대조 후 사진 첨부', 1, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO tasks VALUES (3, '시청사 증축 실시설계 검토', '설계', '도면검토', 4, 3, 3, '2026-08-19', '2026-08-25', '긴급', '검토중', 88, '구조·소방 협의사항 반영', 4, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO tasks VALUES (4, '인허가 보완 도서 작성', '인허가', '문서', 6, 4, 4, '2026-08-23', '2026-08-29', '보통', '진행중', 54, '담당 공무원 의견 반영', 4, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO tasks VALUES (5, '8월 자금집행 보고서', '경영지원', '보고', 8, NULL, NULL, '2026-08-22', '2026-08-27', '보통', '진행중', 62, '법인별 집행 내역 취합', 8, ?, ?)").bind(now, now),
    db.prepare("INSERT OR IGNORE INTO tasks VALUES (6, 'FMS 운영 프로세스 정리', '사업관리', '기획', 9, NULL, NULL, '2026-08-22', '2026-09-04', '보통', '진행중', 38, '사용자별 핵심 흐름 정의', 8, ?, ?)").bind(now, now),
  ]);
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO schedules VALUES (1, '동탄 현장 안전점검', '현장', 1, 1, 1, '2026-08-26T00:00:00Z', '2026-08-26T03:00:00Z', '진행중', ?)").bind(now),
    db.prepare("INSERT OR IGNORE INTO schedules VALUES (2, '구조 협력사 주간회의', '회의', 5, 3, 3, '2026-08-26T01:30:00Z', '2026-08-26T02:30:00Z', '진행중', ?)").bind(now),
    db.prepare("INSERT OR IGNORE INTO schedules VALUES (3, '평택 자재검수', '현장', 2, 2, 2, '2026-08-26T01:00:00Z', '2026-08-26T06:00:00Z', '진행중', ?)").bind(now),
    db.prepare("INSERT OR IGNORE INTO schedules VALUES (4, '고객사 신규 프로젝트 미팅', '외근', 10, NULL, NULL, '2026-08-26T05:00:00Z', '2026-08-26T07:00:00Z', '예정', ?)").bind(now),
  ]);
}

export async function getOrCreateEmployee(user: ChatGPTUser) {
  const db = getD1();
  const existing = await db.prepare('SELECT * FROM employees WHERE auth_user_id = ?').bind(user.userId).first<Record<string, unknown>>();
  if (existing) return existing;
  const now = new Date().toISOString();
  const adminCount = await db.prepare("SELECT COUNT(*) AS count FROM employees WHERE UPPER(access_role) = 'ADMIN' AND auth_user_id IS NOT NULL").first<{ count: number }>();
  const accessRole = Number(adminCount?.count ?? 0) === 0 ? 'ADMIN' : 'EMPLOYEE';
  await db.prepare(`INSERT INTO employees
    (auth_user_id, email, name, department, grade, role, access_role, company_id, status, status_detail,
     annual_leave_minutes, used_leave_minutes, scheduled_leave_minutes, updated_at, joined_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 3, '대기중', '업무 배정 가능', 7200, 0, 0, ?, ?)`)
    .bind(user.userId, user.email, user.fullName ?? user.displayName, accessRole === 'ADMIN' ? '경영진' : '미지정', accessRole === 'ADMIN' ? '대표' : '사원', accessRole === 'ADMIN' ? '사장님' : '신규 직원', accessRole, now, now).run();
  return (await db.prepare('SELECT * FROM employees WHERE auth_user_id = ?').bind(user.userId).first<Record<string, unknown>>())!;
}

export function employeeDto(row: Record<string, unknown>) {
  const legacyStatus: Record<string, string> = { '근무 중': '근무중', '업무 수행 중': '업무수행중', '현장 업무': '현장업무', '휴가 중': '휴가/휴무' };
  const status = String(row.status);
  return {
    id: Number(row.id), name: String(row.name), department: String(row.department ?? '미지정'), grade: String(row.grade ?? '사원'),
    role: String(row.role), accessRole: String(row.access_role ?? 'EMPLOYEE').toUpperCase(), company: String(row.company_name ?? ''), companyId: Number(row.company_id),
    status: legacyStatus[status] ?? status, detail: String(row.status_detail ?? ''), currentTaskId: row.current_task_id ? Number(row.current_task_id) : null,
    currentSiteId: row.current_site_id ? Number(row.current_site_id) : null, currentTask: row.current_task_name ? String(row.current_task_name) : null,
    currentSite: row.current_site_name ? String(row.current_site_name) : null, expectedEndAt: row.expected_end_at ? String(row.expected_end_at) : null,
    annualLeaveMinutes: Number(row.annual_leave_minutes ?? 7200), usedLeaveMinutes: Number(row.used_leave_minutes ?? 0),
    scheduledLeaveMinutes: Number(row.scheduled_leave_minutes ?? 0), updatedAt: String(row.updated_at), initials: String(row.name).slice(0, 2),
  };
}
