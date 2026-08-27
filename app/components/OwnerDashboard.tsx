'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { STATUS_LABELS, type OwnerStatusCode } from '@/app/lib/fms-domain';
import { useAccessibleDialog } from '@/app/lib/useAccessibleDialog';

type EmployeeRow = {
  id: number;
  name: string;
  loginId: string;
  companyId: number;
  companyName: string;
  status: OwnerStatusCode;
  siteName: string | null;
  expectedEndTime: string | null;
  updatedTime: string | null;
  overdue: boolean;
};

type DashboardData = { employees: EmployeeRow[]; dateLabel: string; refreshedAt: string };

const companies = [
  { id: 0, name: '전체' }, { id: 1, name: '삼정건설이엔지' },
  { id: 2, name: '삼정이엔씨건축사사무소' }, { id: 3, name: '삼정이엔엠' },
];
const statusCodes: OwnerStatusCode[] = ['WORK', 'OUTSIDE', 'LEAVE', 'UNREGISTERED'];

export function OwnerDashboard() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [dateLabel, setDateLabel] = useState('');
  const [refreshedAt, setRefreshedAt] = useState('');
  const [company, setCompany] = useState(0);
  const [statusFilter, setStatusFilter] = useState<OwnerStatusCode | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<EmployeeRow | null>(null);
  const [editStatus, setEditStatus] = useState<OwnerStatusCode>('WORK');
  const [siteName, setSiteName] = useState('');
  const [expectedEndTime, setExpectedEndTime] = useState('16:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [dialogRef, onDialogKeyDown] = useAccessibleDialog(Boolean(selected), () => {
    if (!saving) setSelected(null);
  });

  const requestDashboard = useCallback(async (): Promise<DashboardData | null> => {
    const response = await fetch('/api/owner/dashboard', { cache: 'no-store' });
    if (response.status === 401) {
      window.location.assign('/');
      return null;
    }
    const data = await response.json().catch(() => ({})) as Partial<DashboardData> & { error?: string };
    if (!response.ok || !data.employees) throw new Error(data.error ?? '직원 현황을 불러오지 못했습니다.');
    return data as DashboardData;
  }, []);

  const applyDashboard = useCallback((data: DashboardData) => {
    setEmployees(data.employees);
    setDateLabel(data.dateLabel);
    setRefreshedAt(data.refreshedAt);
    setSelected((current) => current ? data.employees.find((item) => item.id === current.id) ?? null : null);
    setLoadError('');
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await requestDashboard();
      if (data) applyDashboard(data);
    } catch (requestError) {
      setLoadError(requestError instanceof Error ? requestError.message : '직원 현황을 불러오지 못했습니다.');
    }
  }, [applyDashboard, requestDashboard]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      requestDashboard()
        .then((data) => { if (!cancelled && data) applyDashboard(data); })
        .catch((requestError: unknown) => {
          if (!cancelled) setLoadError(requestError instanceof Error ? requestError.message : '직원 현황을 불러오지 못했습니다.');
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [applyDashboard, requestDashboard]);

  const companyEmployees = useMemo(
    () => company === 0 ? employees : employees.filter((item) => item.companyId === company),
    [company, employees],
  );
  const counts = useMemo(() => ({
    ALL: companyEmployees.length,
    WORK: companyEmployees.filter((item) => item.status === 'WORK').length,
    OUTSIDE: companyEmployees.filter((item) => item.status === 'OUTSIDE').length,
    LEAVE: companyEmployees.filter((item) => item.status === 'LEAVE').length,
    UNREGISTERED: companyEmployees.filter((item) => item.status === 'UNREGISTERED').length,
  }), [companyEmployees]);
  const chart = useMemo(() => {
    const total = counts.ALL || 1;
    const workEnd = counts.WORK / total * 100;
    const outsideEnd = workEnd + counts.OUTSIDE / total * 100;
    const leaveEnd = outsideEnd + counts.LEAVE / total * 100;
    return {
      style: { background: `conic-gradient(var(--work) 0 ${workEnd}%, var(--outside) ${workEnd}% ${outsideEnd}%, var(--leave) ${outsideEnd}% ${leaveEnd}%, var(--unregistered) ${leaveEnd}% 100%)` } as CSSProperties,
      percent: (code: OwnerStatusCode) => counts.ALL ? Math.round(counts[code] / counts.ALL * 100) : 0,
    };
  }, [counts]);
  const filtered = useMemo(
    () => companyEmployees.filter((item) => (statusFilter === 'ALL' || item.status === statusFilter) && item.name.includes(search.trim())),
    [companyEmployees, search, statusFilter],
  );

  function openEmployee(employee: EmployeeRow) {
    setSelected(employee);
    setEditStatus(employee.status);
    setSiteName(employee.siteName ?? '');
    setExpectedEndTime(employee.expectedEndTime ?? '16:00');
    setError('');
  }

  async function saveStatus() {
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/owner/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selected.id, status: editStatus, siteName, expectedEndTime }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '상태를 변경하지 못했습니다.');
      await load();
      setSelected(null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '상태를 변경하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="owner-page">
      <header className="owner-page-head"><div><span>오늘 직원현황</span><h1>현재 직원 상태를 한눈에 확인하세요</h1><p>{dateLabel}</p></div><div className="refresh-note"><i />30초 자동 새로고침<strong>{refreshedAt || '--:--'} 갱신</strong><button onClick={() => void load()} type="button">지금 새로고침</button></div></header>
      {loadError && <div className="load-error" role="alert"><span>{loadError}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      <section className="company-filters" aria-label="회사 필터">{companies.map((item) => <button aria-pressed={company === item.id} className={company === item.id ? 'active' : ''} key={item.id} onClick={() => { setCompany(item.id); setStatusFilter('ALL'); }} type="button">{item.name}</button>)}</section>
      <section className="status-overview" aria-label="직원 상태 원형 그래프">
        <header><div><span>오늘 상태 요약</span><h2>전체 직원 {counts.ALL}명</h2></div><button aria-pressed={statusFilter === 'ALL'} className={statusFilter === 'ALL' ? 'active' : ''} onClick={() => setStatusFilter('ALL')} type="button">전체 직원 보기</button></header>
        <div className="status-overview-body">
          <div aria-label={`전체 ${counts.ALL}명 중 출근 ${counts.WORK}명, 외근 ${counts.OUTSIDE}명, 휴가 ${counts.LEAVE}명, 미등록 ${counts.UNREGISTERED}명`} className="status-donut" role="img" style={chart.style}><div><strong>{counts.ALL}</strong><span>전체 직원</span></div></div>
          <div className="status-chart-legend">{statusCodes.map((code) => <button aria-pressed={statusFilter === code} className={`${statusFilter === code ? 'active' : ''} legend-${code.toLowerCase()}`} key={code} onClick={() => setStatusFilter(code)} type="button"><i /><span>{STATUS_LABELS[code]}</span><strong>{counts[code]}<small>명</small></strong><em>{chart.percent(code)}%</em></button>)}</div>
        </div>
      </section>
      <section className="employee-list-section">
        <div className="list-toolbar"><div><h2>전체 직원 현황</h2><span>{filtered.length}명 표시</span></div><label className="employee-search"><span aria-hidden="true">⌕</span><input aria-label="직원 이름 검색" placeholder="직원 이름 검색" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        <div className="employee-status-table">
          <div className="employee-table-head"><span>직원</span><span>회사</span><span>상태</span><span>외근 현장</span><span>종료예정</span><span>변경시간</span><span>관리</span></div>
          {filtered.length === 0 && <div className="empty-list">조건에 맞는 직원이 없습니다.</div>}
          {filtered.map((employee) => <button aria-label={`${employee.name} 직원 상태 보기 및 변경`} className={`employee-table-row ${employee.status === 'OUTSIDE' ? 'outside-row' : ''}`} key={employee.id} onClick={() => openEmployee(employee)} type="button"><span className="employee-name"><i>{employee.name.slice(0, 1)}</i><b>{employee.name}</b></span><span className="company-name">{employee.companyName}</span><span><em className={`status-badge badge-${employee.status.toLowerCase()}`}>{STATUS_LABELS[employee.status]}</em></span><span className="site-cell">{employee.siteName ?? '—'}</span><span>{employee.expectedEndTime ?? '—'}{employee.overdue && <em className="overdue-badge">예정시간 초과</em>}</span><span>{employee.updatedTime ?? '—'}</span><span className="row-action-hint">상태 보기</span></button>)}
        </div>
      </section>
      {selected && <div className="modal-backdrop" onMouseDown={(event) => {
        if (!saving && event.target === event.currentTarget) setSelected(null);
      }} role="presentation"><section aria-labelledby="employee-detail-title" aria-modal="true" className="simple-modal employee-detail-modal" onKeyDown={onDialogKeyDown} ref={dialogRef} role="dialog" tabIndex={-1}><button aria-label="닫기" className="modal-close" disabled={saving} onClick={() => setSelected(null)} type="button">×</button><span className="modal-eyebrow">직원 현재상태</span><h2 id="employee-detail-title">{selected.name}</h2><p>{selected.companyName}</p><dl className="detail-list"><div><dt>현재상태</dt><dd><em className={`status-badge badge-${selected.status.toLowerCase()}`}>{STATUS_LABELS[selected.status]}</em></dd></div><div><dt>변경시간</dt><dd>{selected.updatedTime ?? '오늘 미등록'}</dd></div>{selected.status === 'OUTSIDE' && <><div><dt>외근 현장</dt><dd>{selected.siteName}</dd></div><div><dt>종료예정</dt><dd>{selected.expectedEndTime}{selected.overdue && <em className="overdue-badge">예정시간 초과</em>}</dd></div></>}</dl><div className="owner-status-edit"><h3>상태 직접 변경</h3><div className="four-status-buttons">{statusCodes.map((code) => <button className={editStatus === code ? `active ${code.toLowerCase()}` : ''} key={code} onClick={() => setEditStatus(code)} type="button">{STATUS_LABELS[code]}</button>)}</div>{editStatus === 'OUTSIDE' && <div className="outside-fields"><label>현장명<input maxLength={80} placeholder="예: 강남 OO빌딩" value={siteName} onChange={(event) => setSiteName(event.target.value)} /></label><label>예상 종료시간<input type="time" value={expectedEndTime} onChange={(event) => setExpectedEndTime(event.target.value)} /></label></div>}{editStatus === 'UNREGISTERED' && <p className="status-reset-note">저장하면 오늘 상태만 미등록으로 되돌리고 변경 기록은 남깁니다.</p>}{error && <p className="form-error" role="alert">{error}</p>}<button className="wide-primary" disabled={saving} onClick={saveStatus} type="button">상태 변경 저장</button><a className="edit-employee-link" href={`/owner/employees?employee=${selected.id}`}>직원정보 수정</a></div></section></div>}
    </main>
  );
}
