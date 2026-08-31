'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { getChangedEmployeeIds } from '@/app/lib/dashboard-motion';
import { STATUS_LABELS, type OwnerStatusCode } from '@/app/lib/fms-domain';
import { useAccessibleDialog } from '@/app/lib/useAccessibleDialog';
import { useDialogPresence } from '@/app/lib/useDialogPresence';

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
  lastSource: string | null;
  lastActorName: string | null;
  lastNote: string | null;
};

type Company = { id: number; code: string; name: string; status: string };
type DashboardData = {
  employees: EmployeeRow[];
  companies: Company[];
  dateLabel: string;
  refreshedAt: string;
  reviewIssues?: { statusDate: string; employeeId: number; employeeName: string; companyName: string;
    recordHealth: string; recordHealthLabel: string }[];
  reviewIssueCount?: number;
  reviewFrom?: string;
  reviewTo?: string;
};
const statusCodes: OwnerStatusCode[] = ['WORKING', 'OUTSIDE', 'OFF_WORK', 'LEAVE', 'UNREGISTERED'];

function statusClass(code: OwnerStatusCode) {
  return code.toLowerCase().replaceAll('_', '-');
}

export function OwnerDashboard() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [refreshedAt, setRefreshedAt] = useState('');
  const [company, setCompany] = useState(0);
  const [statusFilter, setStatusFilter] = useState<OwnerStatusCode | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<EmployeeRow | null>(null);
  const [editStatus, setEditStatus] = useState<OwnerStatusCode>('WORKING');
  const [siteName, setSiteName] = useState('');
  const [expectedEndTime, setExpectedEndTime] = useState('16:00');
  const [reason, setReason] = useState('');
  const [requestKey, setRequestKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [recentlyUpdatedIds, setRecentlyUpdatedIds] = useState<Set<number>>(() => new Set());
  const [reviewIssues, setReviewIssues] = useState<NonNullable<DashboardData['reviewIssues']>>([]);
  const [reviewIssueCount, setReviewIssueCount] = useState(0);
  const [reviewRange, setReviewRange] = useState({ from: '', to: '' });
  const employeesSnapshotRef = useRef<EmployeeRow[]>([]);
  const highlightTimerRef = useRef<number | null>(null);
  const requestVersionRef = useRef(0);
  const selectedDialog = useDialogPresence(selected);
  const [dialogRef, onDialogKeyDown] = useAccessibleDialog(selectedDialog.mounted, () => {
    if (!saving) setSelected(null);
  }, selectedDialog.value?.id);

  const requestDashboard = useCallback(async (): Promise<DashboardData | null> => {
    const response = await fetch('/api/owner/dashboard', { cache: 'no-store' });
    if (response.status === 401) {
      window.location.assign('/');
      return null;
    }
    const data = await response.json().catch(() => ({})) as Partial<DashboardData> & { error?: string };
    if (!response.ok || !data.employees || !data.companies) {
      throw new Error(data.error ?? '직원 현황을 불러오지 못했습니다.');
    }
    return data as DashboardData;
  }, []);

  const applyDashboard = useCallback((data: DashboardData) => {
    const changedIds = getChangedEmployeeIds(employeesSnapshotRef.current, data.employees);
    employeesSnapshotRef.current = data.employees;
    setEmployees(data.employees);
    setCompanies(data.companies);
    setRefreshedAt(data.refreshedAt);
    setReviewIssues(data.reviewIssues ?? []);
    setReviewIssueCount(data.reviewIssueCount ?? 0);
    setReviewRange({ from: data.reviewFrom ?? '', to: data.reviewTo ?? '' });
    setSelected((current) => current ? data.employees.find((item) => item.id === current.id) ?? null : null);
    setLoadError('');
    setHasLoaded(true);
    if (changedIds.length > 0) {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      setRecentlyUpdatedIds(new Set(changedIds));
      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null;
        setRecentlyUpdatedIds(new Set());
      }, 850);
    }
  }, []);

  const load = useCallback(async () => {
    const requestVersion = ++requestVersionRef.current;
    try {
      const data = await requestDashboard();
      if (data && requestVersion === requestVersionRef.current) applyDashboard(data);
    } catch (requestError) {
      if (requestVersion === requestVersionRef.current) {
        setLoadError(requestError instanceof Error ? requestError.message : '직원 현황을 불러오지 못했습니다.');
      }
    }
  }, [applyDashboard, requestDashboard]);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), 30_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
      requestVersionRef.current += 1;
    };
  }, [load]);

  useEffect(() => () => {
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
  }, []);

  const companyEmployees = useMemo(
    () => company === 0 ? employees : employees.filter((item) => item.companyId === company),
    [company, employees],
  );
  const counts = useMemo(() => ({
    ALL: companyEmployees.length,
    WORKING: companyEmployees.filter((item) => item.status === 'WORKING').length,
    OUTSIDE: companyEmployees.filter((item) => item.status === 'OUTSIDE').length,
    OFF_WORK: companyEmployees.filter((item) => item.status === 'OFF_WORK').length,
    LEAVE: companyEmployees.filter((item) => item.status === 'LEAVE').length,
    UNREGISTERED: companyEmployees.filter((item) => item.status === 'UNREGISTERED').length,
  }), [companyEmployees]);
  const chart = useMemo(() => {
    const total = counts.ALL || 1;
    const workEnd = counts.WORKING / total * 100;
    const outsideEnd = workEnd + counts.OUTSIDE / total * 100;
    const offWorkEnd = outsideEnd + counts.OFF_WORK / total * 100;
    const leaveEnd = offWorkEnd + counts.LEAVE / total * 100;
    return {
      style: { background: `conic-gradient(var(--work) 0 ${workEnd}%, var(--outside) ${workEnd}% ${outsideEnd}%, var(--off-work) ${outsideEnd}% ${offWorkEnd}%, var(--leave) ${offWorkEnd}% ${leaveEnd}%, var(--unregistered) ${leaveEnd}% 100%)` } as CSSProperties,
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
    setReason('');
    setRequestKey(crypto.randomUUID());
    setError('');
  }

  async function saveStatus() {
    if (!selected) return;
    if (reason.trim().length < 2) {
      setError('수정 사유를 2자 이상 입력해 주세요.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/owner/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId: selected.id, status: editStatus, siteName, expectedEndTime, reason, requestKey }),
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

  const dialogEmployee = selectedDialog.value;

  return (
    <main className="owner-page dashboard-page">
      {loadError && <div className="load-error" role="alert"><span>{loadError}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      <section className="dashboard-toolbar" aria-label="회사 선택 및 새로고침 상태">
        <div className="company-filters dashboard-company-filters" aria-label="회사 필터"><button aria-pressed={company === 0} className={company === 0 ? 'active' : ''} onClick={() => { setCompany(0); setStatusFilter('ALL'); }} type="button">전체</button>{companies.map((item) => <button aria-pressed={company === item.id} className={company === item.id ? 'active' : ''} key={item.id} onClick={() => { setCompany(item.id); setStatusFilter('ALL'); }} type="button">{item.name}</button>)}</div>
        <div className="refresh-note"><span className="connection-status"><i />정상</span><span>30초 자동 새로고침</span><strong>{refreshedAt || '--:--'}</strong><button onClick={() => void load()} type="button">지금 새로고침</button></div>
      </section>
      <section className="status-overview" aria-label="직원 상태 원형 그래프">
        <header><div><span>오늘 상태 요약</span><h2>전체 직원 {counts.ALL}명</h2></div></header>
        <div className="status-overview-body">
          <div aria-label={`전체 ${counts.ALL}명 중 출근 ${counts.WORKING}명, 외근 ${counts.OUTSIDE}명, 퇴근 ${counts.OFF_WORK}명, 휴가 ${counts.LEAVE}명, 미등록 ${counts.UNREGISTERED}명`} className="status-donut" role="img" style={chart.style}><div><strong>{counts.ALL}</strong><span>전체 직원</span></div></div>
          <div className="status-chart-legend">{statusCodes.map((code) => <button aria-pressed={statusFilter === code} className={`${statusFilter === code ? 'active' : ''} legend-${statusClass(code)}`} key={code} onClick={() => setStatusFilter(code)} type="button"><i /><span>{STATUS_LABELS[code]}</span><strong>{counts[code]}<small>명</small></strong><em>{chart.percent(code)}%</em></button>)}</div>
        </div>
      </section>
      <section className="dashboard-review" aria-labelledby="dashboard-review-title"><header><div><span>최근 7일</span><h2 id="dashboard-review-title">확인이 필요한 기록</h2></div><div className="dashboard-quick-actions"><a href="/owner/leaves">휴가 등록</a><a href={`/owner/history?tab=monthly&from=${reviewRange.from}&to=${reviewRange.to}&review=1`}>전체 검토 {reviewIssueCount}건</a></div></header>{reviewIssues.length === 0 ? <p>현재 확인이 필요한 근무기록이 없습니다.</p> : <ul>{reviewIssues.slice(0, 5).map((issue) => <li key={`${issue.employeeId}-${issue.statusDate}`}><a href={`/owner/history?tab=daily&date=${issue.statusDate}&employeeId=${issue.employeeId}&health=${issue.recordHealth}`}><span><strong>{issue.employeeName}</strong><small>{issue.companyName} · {issue.statusDate}</small></span><em>{issue.recordHealthLabel}</em></a></li>)}</ul>}</section>
      <section className="employee-list-section">
        <div className="list-toolbar"><div><h2>전체 직원 현황</h2><span>{filtered.length}명 표시</span></div><label className="employee-search"><span aria-hidden="true">⌕</span><input aria-label="직원 이름 검색" placeholder="직원 이름 검색" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        <div aria-busy={!hasLoaded} className={`employee-status-table data-table-motion ${hasLoaded ? 'is-loaded' : ''}`}>
          <div className="employee-table-head"><span>직원</span><span>회사</span><span>상태</span><span>외근 현장</span><span>종료예정</span><span>변경시간</span><span>관리</span></div>
          {!hasLoaded && !loadError && <div className="empty-list" role="status">직원 현황을 불러오는 중입니다…</div>}
          {hasLoaded && filtered.length === 0 && <div className="empty-list">조건에 맞는 직원이 없습니다.</div>}
          {filtered.map((employee) => <button aria-label={`${employee.name} 직원 상태 보기 및 변경`} className={`employee-table-row ${employee.status === 'OUTSIDE' ? 'outside-row' : ''} ${recentlyUpdatedIds.has(employee.id) ? 'recently-updated' : ''}`} key={employee.id} onClick={() => openEmployee(employee)} type="button"><span className="employee-name"><i>{employee.name.slice(0, 1)}</i><b>{employee.name}</b></span><span className="company-name">{employee.companyName}</span><span><em className={`status-badge badge-${statusClass(employee.status)}`}>{STATUS_LABELS[employee.status]}</em></span><span className="site-cell">{employee.siteName ?? '—'}</span><span>{employee.expectedEndTime ?? '—'}{employee.overdue && <em className="overdue-badge">예정시간 초과</em>}</span><span>{employee.updatedTime ?? '—'}</span><span className="row-action-hint">상태 보기</span></button>)}
        </div>
      </section>
      {dialogEmployee && <div className="modal-backdrop" data-state={selectedDialog.state} onMouseDown={(event) => {
        if (!saving && event.target === event.currentTarget) setSelected(null);
      }} role="presentation"><section aria-labelledby="employee-detail-title" aria-modal="true" className="simple-modal employee-detail-modal" onKeyDown={onDialogKeyDown} ref={dialogRef} role="dialog" tabIndex={-1}><button aria-label="닫기" className="modal-close" disabled={saving} onClick={() => setSelected(null)} type="button">×</button><span className="modal-eyebrow">직원 현재상태</span><h2 id="employee-detail-title">{dialogEmployee.name}</h2><p>{dialogEmployee.companyName}</p><dl className="detail-list"><div><dt>현재상태</dt><dd><em className={`status-badge badge-${statusClass(dialogEmployee.status)}`}>{STATUS_LABELS[dialogEmployee.status]}</em></dd></div><div><dt>변경시간</dt><dd>{dialogEmployee.updatedTime ?? '오늘 미등록'}</dd></div>{dialogEmployee.lastActorName && <div><dt>최근 변경</dt><dd>{dialogEmployee.lastActorName}{dialogEmployee.lastSource === 'ADMIN' ? ' · 관리자 수정' : ''}</dd></div>}{dialogEmployee.status === 'OUTSIDE' && <><div><dt>외근 현장</dt><dd>{dialogEmployee.siteName}</dd></div><div><dt>종료예정</dt><dd>{dialogEmployee.expectedEndTime}{dialogEmployee.overdue && <em className="overdue-badge">예정시간 초과</em>}</dd></div></>}</dl><div className="owner-status-edit"><h3>상태 직접 변경</h3>{dialogEmployee.status === 'LEAVE' && <p className="status-reset-note">휴가 상태는 휴가관리에서 취소 또는 수정해 주세요. <a href="/owner/leaves">휴가관리로 이동</a></p>}<div className="four-status-buttons">{statusCodes.map((code) => <button className={editStatus === code ? `active ${statusClass(code)}` : ''} disabled={dialogEmployee.status === 'LEAVE'} key={code} onClick={() => setEditStatus(code)} type="button">{STATUS_LABELS[code]}</button>)}</div>{editStatus === 'OUTSIDE' && dialogEmployee.status !== 'LEAVE' && <div className="outside-fields"><label>현장명<input maxLength={80} placeholder="예: 강남 OO빌딩" value={siteName} onChange={(event) => setSiteName(event.target.value)} /></label><label>예상 종료시간<input type="time" value={expectedEndTime} onChange={(event) => setExpectedEndTime(event.target.value)} /></label></div>}{editStatus === 'UNREGISTERED' && <p className="status-reset-note">저장하면 오늘 상태만 미등록으로 되돌리고 이전 기록과 관리자 수정 이력은 보존합니다.</p>}<label className="correction-reason">수정 사유 <span>필수</span><textarea autoFocus={editStatus !== 'OUTSIDE' && dialogEmployee.status !== 'LEAVE'} disabled={dialogEmployee.status === 'LEAVE'} maxLength={300} placeholder="예: 현장 연락을 확인하여 출근 시간 정정" value={reason} onChange={(event) => setReason(event.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="wide-primary" disabled={saving || dialogEmployee.status === 'LEAVE' || reason.trim().length < 2} onClick={() => void saveStatus()} type="button">{saving ? '저장 중…' : '상태 변경 저장'}</button><div className="employee-modal-links"><a className="edit-employee-link" href={`/owner/employees/${dialogEmployee.id}`}>직원 상세 보기</a><a className="edit-employee-link" href={`/owner/employees?employee=${dialogEmployee.id}`}>기본정보 수정</a></div></div></section></div>}
    </main>
  );
}
