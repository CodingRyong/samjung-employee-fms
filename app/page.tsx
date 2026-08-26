'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';

type Employee = { id: number; name: string; department: string; grade: string; role: string; accessRole: 'EMPLOYEE' | 'MANAGER' | 'ADMIN'; company: string; companyId: number; status: string; detail: string; currentTaskId: number | null; currentSiteId: number | null; currentTask: string | null; currentSite: string | null; expectedEndAt: string | null; annualLeaveMinutes: number; usedLeaveMinutes: number; scheduledLeaveMinutes: number; updatedAt: string; initials: string };
type WorkSite = { id: number; name: string; address: string; companyId: number; customer: string; manager: string; workType: string; startAt: string; endAt: string; status: string; progress: number; assignees: string };
type Task = { id: number; name: string; category: string; taskType: string; assignee: string; companyId: number; site: string | null; customer: string | null; startDate: string; dueDate: string; priority: string; status: string; progress: number; instruction: string };
type Schedule = { id: number; title: string; type: string; startAt: string; endAt: string; site: string | null; task: string | null; status: string };
type Attendance = { workDate: string; clockInAt: string; clockOutAt: string | null; siteWorkMinutes: number; outsideWorkMinutes: number };

const statusMeta = [
  ['전체', 'all', '#6d7480'], ['근무중', '근무중', '#248268'], ['현장', '현장업무', '#2777a6'],
  ['업무중', '업무수행중', '#6f5d9b'], ['외근', '외근/출장', '#c17b25'], ['휴가', '휴가/휴무', '#b84c5f'], ['미출근', '미출근', '#8d949e'],
] as const;

const initialEmployees: Employee[] = [
  { id: 1, name: '김도윤', department: '현장운영팀', grade: '차장', role: '현장소장', accessRole: 'MANAGER', company: '삼정건설이엔지', companyId: 1, status: '현장업무', detail: '화성 동탄 물류센터', currentTaskId: 1, currentSiteId: 1, currentTask: '주간 공정 점검', currentSite: '화성 동탄 물류센터', expectedEndAt: '2026-08-26T17:00:00+09:00', annualLeaveMinutes: 7200, usedLeaveMinutes: 1680, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T08:46:00+09:00', initials: '김도' },
  { id: 2, name: '정하늘', department: '안전관리팀', grade: '대리', role: '안전관리', accessRole: 'EMPLOYEE', company: '삼정건설이엔지', companyId: 1, status: '외근/출장', detail: '평택 자재검수', currentTaskId: 2, currentSiteId: 2, currentTask: '자재 반입 검수', currentSite: '평택 반도체 지원동', expectedEndAt: '2026-08-26T15:00:00+09:00', annualLeaveMinutes: 7200, usedLeaveMinutes: 960, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T09:04:00+09:00', initials: '정하' },
  { id: 3, name: '강민호', department: '공사관리팀', grade: '과장', role: '공사관리', accessRole: 'EMPLOYEE', company: '삼정건설이엔지', companyId: 1, status: '대기중', detail: '업무 배정 가능', currentTaskId: null, currentSiteId: null, currentTask: null, currentSite: null, expectedEndAt: null, annualLeaveMinutes: 7200, usedLeaveMinutes: 1440, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T08:31:00+09:00', initials: '강민' },
  { id: 4, name: '이서연', department: '건축설계팀', grade: '책임', role: '건축사', accessRole: 'MANAGER', company: '삼정이엔씨건축사사무소', companyId: 2, status: '업무수행중', detail: '시청사 실시설계 검토', currentTaskId: 3, currentSiteId: 3, currentTask: '시청사 증축 실시설계 검토', currentSite: '화성시청 별관 증축', expectedEndAt: '2026-08-26T16:30:00+09:00', annualLeaveMinutes: 7200, usedLeaveMinutes: 3120, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T08:52:00+09:00', initials: '이서' },
  { id: 5, name: '최유진', department: '건축설계팀', grade: '대리', role: '설계담당', accessRole: 'EMPLOYEE', company: '삼정이엔씨건축사사무소', companyId: 2, status: '회의/교육', detail: '구조 협력사 주간회의', currentTaskId: null, currentSiteId: null, currentTask: null, currentSite: null, expectedEndAt: '2026-08-26T11:30:00+09:00', annualLeaveMinutes: 7200, usedLeaveMinutes: 1440, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T10:30:00+09:00', initials: '최유' },
  { id: 6, name: '윤지수', department: '인허가팀', grade: '과장', role: '인허가담당', accessRole: 'EMPLOYEE', company: '삼정이엔씨건축사사무소', companyId: 2, status: '근무중', detail: '인허가 도서 작성', currentTaskId: 4, currentSiteId: 4, currentTask: '인허가 보완 도서 작성', currentSite: '용인 플랫폼시티 오피스', expectedEndAt: '2026-08-26T18:00:00+09:00', annualLeaveMinutes: 7680, usedLeaveMinutes: 2400, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T08:39:00+09:00', initials: '윤지' },
  { id: 7, name: '박준호', department: '공무팀', grade: '과장', role: '공무담당', accessRole: 'EMPLOYEE', company: '삼정이엔엠', companyId: 3, status: '휴가/휴무', detail: '연차', currentTaskId: null, currentSiteId: null, currentTask: null, currentSite: null, expectedEndAt: null, annualLeaveMinutes: 7200, usedLeaveMinutes: 3360, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T00:00:00+09:00', initials: '박준' },
  { id: 8, name: '한민재', department: '경영지원팀', grade: '대리', role: '경영지원', accessRole: 'ADMIN', company: '삼정이엔엠', companyId: 3, status: '근무중', detail: '8월 자금집행 보고서', currentTaskId: 5, currentSiteId: null, currentTask: '8월 자금집행 보고서', currentSite: null, expectedEndAt: '2026-08-26T18:00:00+09:00', annualLeaveMinutes: 7200, usedLeaveMinutes: 1920, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T08:42:00+09:00', initials: '한민' },
  { id: 9, name: '오수빈', department: '사업관리팀', grade: '주임', role: '사업관리', accessRole: 'EMPLOYEE', company: '삼정이엔엠', companyId: 3, status: '업무수행중', detail: 'FMS 운영안 작성', currentTaskId: 6, currentSiteId: null, currentTask: 'FMS 운영 프로세스 정리', currentSite: null, expectedEndAt: '2026-08-26T17:30:00+09:00', annualLeaveMinutes: 7200, usedLeaveMinutes: 1200, scheduledLeaveMinutes: 0, updatedAt: '2026-08-26T09:12:00+09:00', initials: '오수' },
];

const initialSites: WorkSite[] = [
  { id: 1, name: '화성 동탄 물류센터', address: '경기 화성시 동탄산단로 82', companyId: 1, customer: '동탄로지스', manager: '김도윤', workType: '시공·안전점검', startAt: '2026-08-26T09:00:00+09:00', endAt: '2026-08-26T17:00:00+09:00', status: '진행중', progress: 68, assignees: '김도윤, 임채원' },
  { id: 2, name: '평택 반도체 지원동', address: '경기 평택시 고덕중앙로 120', companyId: 1, customer: '평택테크', manager: '강민호', workType: '자재검수', startAt: '2026-08-26T10:00:00+09:00', endAt: '2026-08-26T15:00:00+09:00', status: '진행중', progress: 42, assignees: '정하늘' },
  { id: 3, name: '화성시청 별관 증축', address: '경기 화성시 남양읍 시청로 159', companyId: 2, customer: '화성시청', manager: '이서연', workType: '설계협의', startAt: '2026-08-26T13:00:00+09:00', endAt: '2026-08-26T16:00:00+09:00', status: '예정', progress: 24, assignees: '이서연, 최유진' },
];

const initialTasks: Task[] = [
  { id: 1, name: '동탄 물류센터 주간 공정 점검', category: '현장운영', taskType: '점검', assignee: '김도윤', companyId: 1, site: '화성 동탄 물류센터', customer: '동탄로지스', startDate: '2026-08-24', dueDate: '2026-08-26', priority: '높음', status: '진행중', progress: 75, instruction: '안전 체크리스트와 공정률 보고' },
  { id: 2, name: '평택 자재 반입 검수', category: '현장운영', taskType: '검수', assignee: '정하늘', companyId: 1, site: '평택 반도체 지원동', customer: '평택테크', startDate: '2026-08-26', dueDate: '2026-08-26', priority: '높음', status: '진행중', progress: 45, instruction: '규격서 대조 후 사진 첨부' },
  { id: 3, name: '시청사 증축 실시설계 검토', category: '설계', taskType: '도면검토', assignee: '이서연', companyId: 2, site: '화성시청 별관 증축', customer: '화성시청', startDate: '2026-08-19', dueDate: '2026-08-25', priority: '긴급', status: '검토중', progress: 88, instruction: '구조·소방 협의사항 반영' },
  { id: 4, name: '인허가 보완 도서 작성', category: '인허가', taskType: '문서', assignee: '윤지수', companyId: 2, site: '용인 플랫폼시티 오피스', customer: '세움디벨롭', startDate: '2026-08-23', dueDate: '2026-08-29', priority: '보통', status: '진행중', progress: 54, instruction: '담당 공무원 의견 반영' },
  { id: 5, name: '8월 자금집행 보고서', category: '경영지원', taskType: '보고', assignee: '한민재', companyId: 3, site: null, customer: null, startDate: '2026-08-22', dueDate: '2026-08-27', priority: '보통', status: '진행중', progress: 62, instruction: '법인별 집행 내역 취합' },
];

const initialSchedules: Schedule[] = [{ id: 1, title: '운영회의', type: '회의', startAt: '2026-08-26T09:30:00+09:00', endAt: '2026-08-26T10:30:00+09:00', site: null, task: null, status: '완료' }, { id: 2, title: '8월 자금집행 보고서', type: '업무', startAt: '2026-08-26T10:30:00+09:00', endAt: '2026-08-26T17:30:00+09:00', site: null, task: '8월 자금집행 보고서', status: '진행중' }];

function timeText(value: string | null) { return value ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '—'; }
function statusClass(status: string) { return `op-status status-${status.replaceAll('/', '-').replaceAll(' ', '')}`; }

export default function DashboardPage() {
  const params = useSearchParams();
  const companyId = params.get('company') ? Number(params.get('company')) : null;
  const [employees, setEmployees] = useState(initialEmployees);
  const [sites, setSites] = useState(initialSites);
  const [tasks, setTasks] = useState(initialTasks);
  const [schedules, setSchedules] = useState(initialSchedules);
  const [current, setCurrent] = useState<Employee>(initialEmployees[7]);
  const [attendance, setAttendance] = useState<Attendance | null>(null);
  const [attendanceCount, setAttendanceCount] = useState(6);
  const [filter, setFilter] = useState('all');
  const [authenticated, setAuthenticated] = useState(false);
  const [statusModal, setStatusModal] = useState(false);
  const [leaveModal, setLeaveModal] = useState(false);
  const [statusDraft, setStatusDraft] = useState({ status: '근무중', detail: '', expectedEndAt: '' });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => { fetch('/api/dashboard').then(async (response) => { if (!response.ok) return; const data = await response.json() as { currentEmployee: Employee; employees: Employee[]; sites: WorkSite[]; tasks: Task[]; schedules: Schedule[]; attendance: Attendance | null; attendanceCount: number }; setAuthenticated(true); setCurrent(data.currentEmployee); setEmployees(data.employees); setSites(data.sites); setTasks(data.tasks); setSchedules(data.schedules); setAttendance(data.attendance); setAttendanceCount(data.attendanceCount); }).catch(() => undefined); }, []);
  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(''), 3000); return () => window.clearTimeout(id); }, [toast]);

  const companyEmployees = useMemo(() => employees.filter((employee) => !companyId || employee.companyId === companyId), [employees, companyId]);
  const visibleEmployees = companyEmployees.filter((employee) => filter === 'all' || (filter === '미출근' ? !['근무중', '업무수행중', '현장업무', '외근/출장', '회의/교육', '대기중', '휴가/휴무', '퇴근'].includes(employee.status) : employee.status === filter));
  const visibleSites = sites.filter((site) => !companyId || site.companyId === companyId);
  const visibleTasks = tasks.filter((task) => !companyId || task.companyId === companyId);
  const missedCount = Math.max(0, companyEmployees.length - Math.min(attendanceCount, companyEmployees.length) - companyEmployees.filter((employee) => employee.status === '휴가/휴무').length);

  const summaryCount = (key: string) => key === 'all' ? companyEmployees.length : key === '미출근' ? missedCount : companyEmployees.filter((employee) => employee.status === key).length;
  const ensureLogin = () => { if (!authenticated) { window.location.href = '/signin-with-chatgpt?return_to=%2F'; return false; } return true; };

  async function recordAttendance() {
    if (!ensureLogin()) return;
    const action = !attendance ? 'clockIn' : attendance.clockOutAt ? null : 'clockOut';
    if (!action) { setToast('오늘 출퇴근 기록이 완료되었습니다.'); return; }
    setSaving(true);
    try { const response = await fetch('/api/attendance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) }); const data = await response.json() as { attendance?: Attendance; message?: string; error?: string }; if (!response.ok) throw new Error(data.error); setAttendance(data.attendance!); setCurrent((employee) => ({ ...employee, status: action === 'clockIn' ? '근무중' : '퇴근', detail: action === 'clockIn' ? '출근' : '퇴근 완료' })); setToast(data.message ?? '기록되었습니다.'); } catch (error) { setToast(error instanceof Error ? error.message : '기록하지 못했습니다.'); } finally { setSaving(false); }
  }

  function openStatus(status: string) { setStatusDraft({ status, detail: status === current.status ? current.detail : '', expectedEndAt: '' }); setStatusModal(true); }
  async function saveStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!ensureLogin()) return; setSaving(true);
    try { const response = await fetch('/api/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(statusDraft) }); const data = await response.json() as { employee?: Employee; message?: string; error?: string }; if (!response.ok) throw new Error(data.error); setCurrent(data.employee!); setEmployees((items) => items.map((item) => item.id === data.employee!.id ? data.employee! : item)); setStatusModal(false); setToast(data.message ?? '상태가 변경되었습니다.'); } catch (error) { setToast(error instanceof Error ? error.message : '상태를 저장하지 못했습니다.'); } finally { setSaving(false); }
  }

  async function saveLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!ensureLogin()) return; setSaving(true); const form = new FormData(event.currentTarget); const date = String(form.get('date')); const type = String(form.get('leaveType')); const minutes = type.includes('반차') ? 240 : type === '시간차' ? Number(form.get('hours')) * 60 : 480;
    try { const response = await fetch('/api/leave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ leaveType: type, startAt: `${date}T09:00:00+09:00`, endAt: `${date}T18:00:00+09:00`, minutes, reason: form.get('reason') }) }); const data = await response.json() as { message?: string; error?: string }; if (!response.ok) throw new Error(data.error); setLeaveModal(false); setToast(data.message ?? '휴가를 신청했습니다.'); } catch (error) { setToast(error instanceof Error ? error.message : '휴가를 신청하지 못했습니다.'); } finally { setSaving(false); }
  }

  return <>
    <section className="employee-mobile-home">
      <div className="mobile-status-hero"><div><span>현재 상태</span><strong>{current.status}</strong><p>{current.detail}</p></div><i className={statusClass(current.status)}>{current.status}</i></div>
      <button className="mobile-attendance" onClick={recordAttendance} type="button"><span>{!attendance ? '◷' : attendance.clockOutAt ? '✓' : '↗'}</span><b>{!attendance ? '출근하기' : attendance.clockOutAt ? '퇴근 완료' : '퇴근하기'}</b><small>{attendance ? `${timeText(attendance.clockInAt)} 출근` : '버튼을 누르면 현재 시간이 기록됩니다.'}</small></button>
      <div className="mobile-today"><div className="section-caption"><h2>오늘 일정</h2><span>{schedules.length}건</span></div>{schedules.slice(0, 2).map((schedule) => <article key={schedule.id}><time>{timeText(schedule.startAt)}</time><div><b>{schedule.title}</b><span>{schedule.type} · {schedule.status}</span></div></article>)}</div>
      <div className="mobile-current-task"><span>현재 업무</span><strong>{current.currentTask ?? current.detail}</strong><small>{current.expectedEndAt ? `예상 종료 ${timeText(current.expectedEndAt)}` : '예상 종료시간 미지정'}</small></div>
      <div className="mobile-quick-grid"><button onClick={() => openStatus('현장업무')} type="button"><span>⌖</span>현장업무 시작</button><button onClick={() => openStatus('업무수행중')} type="button"><span>▣</span>업무 시작</button><button onClick={() => openStatus('근무중')} type="button"><span>✓</span>업무 완료</button><button onClick={() => setLeaveModal(true)} type="button"><span>☼</span>휴가 신청</button></div>
    </section>

    <section className="desktop-dashboard">
      <div className="dashboard-toolbar"><div><span className="today-label">TODAY</span><strong>2026년 8월 26일 수요일</strong><small>오전 8:00 기준 운영 현황</small></div><div><button className="toolbar-attendance" onClick={recordAttendance} disabled={saving} type="button">{!attendance ? '◷ 출근하기' : attendance.clockOutAt ? '✓ 퇴근 완료' : `↗ 퇴근하기 · ${timeText(attendance.clockInAt)}`}</button><button className="toolbar-status" onClick={() => openStatus(current.status)} type="button">내 상태 변경</button></div></div>

      <div className="status-summary" aria-label="직원 상태 요약">{statusMeta.map(([label, key, color]) => <button className={filter === key ? 'active' : ''} key={key} onClick={() => setFilter(key)} style={{ '--metric-color': color } as React.CSSProperties} type="button"><span>{label}</span><strong>{summaryCount(key)}</strong><i /></button>)}</div>

      <div className="dashboard-primary-grid">
        <section className="data-panel employee-live-panel"><div className="data-panel-head"><div><h2>직원 실시간 현황</h2><p>업무 배정 가능 여부와 현재 위치를 확인합니다.</p></div><span>{visibleEmployees.length}명 표시</span></div><div className="table-scroll"><div className="employee-ops-table ops-table"><div className="ops-head"><span>직원명</span><span>부서 / 직급</span><span>현재상태</span><span>현재업무</span><span>현장</span><span>시작</span><span>예상종료</span></div>{visibleEmployees.map((employee) => <div className="ops-row" key={employee.id}><span className="employee-cell"><i>{employee.initials}</i><b>{employee.name}</b></span><span><b>{employee.department}</b><small>{employee.grade}</small></span><span><i className={statusClass(employee.status)}>{employee.status}</i></span><span title={employee.currentTask ?? employee.detail}>{employee.currentTask ?? employee.detail}</span><span>{employee.currentSite ?? '—'}</span><time>{timeText(employee.updatedAt)}</time><time>{timeText(employee.expectedEndAt)}</time></div>)}</div></div></section>

        <aside className="dashboard-alerts"><section><div className="data-panel-head compact"><div><h2>업무 주의사항</h2><p>지연 및 긴급 업무</p></div><b>{visibleTasks.filter((task) => task.dueDate < '2026-08-26').length}</b></div>{visibleTasks.slice(0, 4).map((task) => <article className="task-alert" key={task.id}><span className={`priority priority-${task.priority}`}>{task.priority}</span><div><b>{task.name}</b><small>{task.assignee} · {task.dueDate < '2026-08-26' ? '1일 지연' : `마감 ${task.dueDate.slice(5).replace('-', '.')}`}</small></div><em>{task.progress}%</em></article>)}</section><section><div className="data-panel-head compact"><div><h2>오늘 휴가·미출근</h2><p>배정 전 확인이 필요합니다.</p></div></div>{companyEmployees.filter((employee) => employee.status === '휴가/휴무').map((employee) => <article className="away-person" key={employee.id}><i>{employee.initials}</i><div><b>{employee.name}</b><span>{employee.department} · {employee.detail}</span></div><em>휴가</em></article>)}{missedCount > 0 && <article className="away-person missed"><i>?</i><div><b>미출근 {missedCount}명</b><span>출근 기록이 없습니다.</span></div><em>확인</em></article>}</section></aside>
      </div>

      <section className="data-panel today-sites-panel"><div className="data-panel-head"><div><h2>오늘 현장</h2><p>오늘 방문·작업 예정인 현장을 시간순으로 표시합니다.</p></div><a href="/sites">전체 현장 보기 →</a></div><div className="table-scroll"><div className="site-ops-table ops-table"><div className="ops-head"><span>현장명 / 주소</span><span>업무종류</span><span>담당자</span><span>작업시간</span><span>진행률</span><span>현장상태</span></div>{visibleSites.map((site) => <div className="ops-row" key={site.id}><span><b>{site.name}</b><small>{site.address}</small></span><span>{site.workType}</span><span>{site.assignees}</span><time>{timeText(site.startAt)}–{timeText(site.endAt)}</time><span className="progress-cell"><i><b style={{ width: `${site.progress}%` }} /></i><em>{site.progress}%</em></span><span><i className={`site-state ${site.status}`}>{site.status}</i></span></div>)}</div></div></section>
    </section>

    {statusModal && <div className="ops-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setStatusModal(false); }} role="presentation"><form className="ops-modal" onSubmit={saveStatus}><div className="ops-modal-head"><div><span>STATUS</span><h2>내 상태 변경</h2></div><button onClick={() => setStatusModal(false)} type="button">×</button></div><label>상태<select value={statusDraft.status} onChange={(event) => setStatusDraft({ ...statusDraft, status: event.target.value })}>{['근무중', '업무수행중', '현장업무', '외근/출장', '회의/교육', '대기중', '휴가/휴무', '퇴근'].map((status) => <option key={status}>{status}</option>)}</select></label><label>현재 업무 / 장소<input value={statusDraft.detail} onChange={(event) => setStatusDraft({ ...statusDraft, detail: event.target.value })} placeholder="예: 동탄 물류센터 안전점검" /></label><label>예상 종료시간<input type="datetime-local" value={statusDraft.expectedEndAt} onChange={(event) => setStatusDraft({ ...statusDraft, expectedEndAt: event.target.value })} /></label><div className="ops-modal-actions"><button onClick={() => setStatusModal(false)} type="button">취소</button><button className="confirm" disabled={saving} type="submit">{saving ? '저장 중…' : '상태 저장'}</button></div></form></div>}
    {leaveModal && <div className="ops-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setLeaveModal(false); }} role="presentation"><form className="ops-modal" onSubmit={saveLeave}><div className="ops-modal-head"><div><span>LEAVE</span><h2>휴가 신청</h2></div><button onClick={() => setLeaveModal(false)} type="button">×</button></div><label>휴가종류<select name="leaveType">{['연차', '오전반차', '오후반차', '시간차', '병가', '대체휴무'].map((type) => <option key={type}>{type}</option>)}</select></label><div className="leave-balance-line"><span>사용 가능</span><strong>{((current.annualLeaveMinutes - current.usedLeaveMinutes - current.scheduledLeaveMinutes) / 480).toFixed(1)}일</strong></div><label>사용일<input name="date" min="2026-08-26" required type="date" /></label><label>시간차 사용시간<input defaultValue="1" max="8" min="1" name="hours" type="number" /></label><label>사유<input name="reason" placeholder="휴가 사유를 입력하세요" /></label><div className="ops-modal-actions"><button onClick={() => setLeaveModal(false)} type="button">취소</button><button className="confirm" disabled={saving} type="submit">{saving ? '신청 중…' : '승인 요청'}</button></div></form></div>}
    {toast && <div className="ops-toast" role="status"><span>✓</span>{toast}</div>}
  </>;
}
