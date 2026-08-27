'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import type { DailyStatusCode } from '@/db/simple-service';

type StatusCode = DailyStatusCode | 'UNREGISTERED';
type EmployeeRow = { id: number; name: string; loginId: string; companyId: number; companyName: string; status: StatusCode; siteName: string | null; expectedEndTime: string | null; updatedTime: string | null; overdue: boolean };
const companies = [{ id: 0, name: '전체' }, { id: 1, name: '삼정건설이엔지' }, { id: 2, name: '삼정이엔씨건축사사무소' }, { id: 3, name: '삼정이엔엠' }];
const statusMeta: Record<StatusCode, { label: string; short: string }> = {
  WORK: { label: '출근', short: '출근' }, OUTSIDE: { label: '외근', short: '외근' }, LEAVE: { label: '휴가', short: '휴가' }, UNREGISTERED: { label: '미등록', short: '미등록' },
};

export function OwnerDashboard() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [dateLabel, setDateLabel] = useState(''); const [refreshedAt, setRefreshedAt] = useState('');
  const [company, setCompany] = useState(0); const [statusFilter, setStatusFilter] = useState<StatusCode | 'ALL'>('ALL'); const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<EmployeeRow | null>(null); const [editStatus, setEditStatus] = useState<DailyStatusCode>('WORK');
  const [siteName, setSiteName] = useState(''); const [expectedEndTime, setExpectedEndTime] = useState('16:00'); const [saving, setSaving] = useState(false); const [error, setError] = useState('');

  const load = useCallback(async () => {
    const response = await fetch('/api/owner/dashboard', { cache: 'no-store' });
    if (response.status === 401) return window.location.assign('/'); if (!response.ok) return;
    const data = await response.json() as { employees: EmployeeRow[]; dateLabel: string; refreshedAt: string };
    setEmployees(data.employees); setDateLabel(data.dateLabel); setRefreshedAt(data.refreshedAt);
    setSelected((current) => current ? data.employees.find((item) => item.id === current.id) ?? null : null);
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 30_000); return () => window.clearInterval(timer); }, [load]);

  const companyEmployees = useMemo(() => company === 0 ? employees : employees.filter((item) => item.companyId === company), [company, employees]);
  const counts = useMemo(() => ({ ALL: companyEmployees.length, WORK: companyEmployees.filter((item) => item.status === 'WORK').length, OUTSIDE: companyEmployees.filter((item) => item.status === 'OUTSIDE').length, LEAVE: companyEmployees.filter((item) => item.status === 'LEAVE').length, UNREGISTERED: companyEmployees.filter((item) => item.status === 'UNREGISTERED').length }), [companyEmployees]);
  const chart = useMemo(() => {
    const total = counts.ALL || 1;
    const workEnd = counts.WORK / total * 100;
    const outsideEnd = workEnd + counts.OUTSIDE / total * 100;
    const leaveEnd = outsideEnd + counts.LEAVE / total * 100;
    return { style: { background: `conic-gradient(var(--work) 0 ${workEnd}%, var(--outside) ${workEnd}% ${outsideEnd}%, var(--leave) ${outsideEnd}% ${leaveEnd}%, var(--unregistered) ${leaveEnd}% 100%)` } as CSSProperties, percent: (code: StatusCode) => counts.ALL ? Math.round(counts[code] / counts.ALL * 100) : 0 };
  }, [counts]);
  const filtered = useMemo(() => companyEmployees.filter((item) => (statusFilter === 'ALL' || item.status === statusFilter) && item.name.includes(search.trim())), [companyEmployees, search, statusFilter]);

  function openEmployee(employee: EmployeeRow) {
    setSelected(employee); setEditStatus(employee.status === 'UNREGISTERED' ? 'WORK' : employee.status);
    setSiteName(employee.siteName ?? ''); setExpectedEndTime(employee.expectedEndTime ?? '16:00'); setError('');
  }

  async function saveStatus() {
    if (!selected) return; setSaving(true); setError('');
    const response = await fetch('/api/owner/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: selected.id, status: editStatus, siteName, expectedEndTime }) });
    const data = await response.json() as { error?: string };
    if (!response.ok) { setError(data.error ?? '상태를 변경하지 못했습니다.'); setSaving(false); return; }
    await load(); setSelected(null); setSaving(false);
  }

  return (
    <main className="owner-page">
      <header className="owner-page-head"><div><span>오늘 직원현황</span><h1>현재 직원 상태를 한눈에 확인하세요</h1><p>{dateLabel}</p></div><div className="refresh-note"><i />30초 자동 새로고침<strong>{refreshedAt || '--:--'} 갱신</strong><button onClick={() => void load()} type="button">지금 새로고침</button></div></header>
      <section className="company-filters" aria-label="회사 필터">{companies.map((item) => <button className={company === item.id ? 'active' : ''} key={item.id} onClick={() => { setCompany(item.id); setStatusFilter('ALL'); }} type="button">{item.name}</button>)}</section>
      <section className="status-overview" aria-label="직원 상태 원형 그래프">
        <header><div><span>오늘 상태 요약</span><h2>전체 직원 {counts.ALL}명</h2></div><button className={statusFilter === 'ALL' ? 'active' : ''} onClick={() => setStatusFilter('ALL')} type="button">전체 직원 보기</button></header>
        <div className="status-overview-body">
          <div aria-label={`전체 ${counts.ALL}명 중 출근 ${counts.WORK}명, 외근 ${counts.OUTSIDE}명, 휴가 ${counts.LEAVE}명, 미등록 ${counts.UNREGISTERED}명`} className="status-donut" role="img" style={chart.style}><div><strong>{counts.ALL}</strong><span>전체 직원</span></div></div>
          <div className="status-chart-legend">{(['WORK', 'OUTSIDE', 'LEAVE', 'UNREGISTERED'] as const).map((code) => <button className={`${statusFilter === code ? 'active' : ''} legend-${code.toLowerCase()}`} key={code} onClick={() => setStatusFilter(code)} type="button"><i /><span>{statusMeta[code].label}</span><strong>{counts[code]}<small>명</small></strong><em>{chart.percent(code)}%</em></button>)}</div>
        </div>
      </section>
      <section className="employee-list-section">
        <div className="list-toolbar"><div><h2>전체 직원 현황</h2><span>{filtered.length}명 표시</span></div><label className="employee-search"><span>⌕</span><input aria-label="직원 이름 검색" placeholder="직원 이름 검색" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        <div className="employee-status-table">
          <div className="employee-table-head"><span>직원</span><span>회사</span><span>상태</span><span>외근 현장</span><span>종료예정</span><span>변경시간</span></div>
          {filtered.length === 0 && <div className="empty-list">조건에 맞는 직원이 없습니다.</div>}
          {filtered.map((employee) => <button className={`employee-table-row ${employee.status === 'OUTSIDE' ? 'outside-row' : ''}`} key={employee.id} onClick={() => openEmployee(employee)} type="button"><span className="employee-name"><i>{employee.name.slice(0, 1)}</i><b>{employee.name}</b></span><span className="company-name">{employee.companyName}</span><span><em className={`status-badge badge-${employee.status.toLowerCase()}`}>{statusMeta[employee.status].label}</em></span><span className="site-cell">{employee.siteName ?? '—'}</span><span>{employee.expectedEndTime ?? '—'}{employee.overdue && <em className="overdue-badge">예정시간 초과</em>}</span><span>{employee.updatedTime ?? '—'}</span></button>)}
        </div>
      </section>
      {selected && <div className="modal-backdrop" role="presentation"><section aria-labelledby="employee-detail-title" aria-modal="true" className="simple-modal employee-detail-modal" role="dialog"><button aria-label="닫기" className="modal-close" onClick={() => setSelected(null)} type="button">×</button><span className="modal-eyebrow">직원 현재상태</span><h2 id="employee-detail-title">{selected.name}</h2><p>{selected.companyName}</p><dl className="detail-list"><div><dt>현재상태</dt><dd><em className={`status-badge badge-${selected.status.toLowerCase()}`}>{statusMeta[selected.status].label}</em></dd></div><div><dt>변경시간</dt><dd>{selected.updatedTime ?? '오늘 미등록'}</dd></div>{selected.status === 'OUTSIDE' && <><div><dt>외근 현장</dt><dd>{selected.siteName}</dd></div><div><dt>종료예정</dt><dd>{selected.expectedEndTime}{selected.overdue && <em className="overdue-badge">예정시간 초과</em>}</dd></div></>}</dl><div className="owner-status-edit"><h3>상태 직접 변경</h3><div className="three-status-buttons">{(['WORK', 'OUTSIDE', 'LEAVE'] as const).map((code) => <button className={editStatus === code ? `active ${code.toLowerCase()}` : ''} key={code} onClick={() => setEditStatus(code)} type="button">{statusMeta[code].label}</button>)}</div>{editStatus === 'OUTSIDE' && <div className="outside-fields"><label>현장명<input placeholder="예: 강남 OO빌딩" value={siteName} onChange={(event) => setSiteName(event.target.value)} /></label><label>예상 종료시간<input type="time" value={expectedEndTime} onChange={(event) => setExpectedEndTime(event.target.value)} /></label></div>}{error && <p className="form-error">{error}</p>}<button className="wide-primary" disabled={saving} onClick={saveStatus} type="button">상태 변경 저장</button><a className="edit-employee-link" href={`/owner/employees?employee=${selected.id}`}>직원정보 수정</a></div></section></div>}
    </main>
  );
}
