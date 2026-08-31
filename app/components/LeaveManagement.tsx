'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAccessibleDialog } from '@/app/lib/useAccessibleDialog';
import { useDialogPresence } from '@/app/lib/useDialogPresence';

type Company = { id: number; name: string; status: string };
type Employee = { id: number; name: string; companyId: number; companyName: string; isActive: boolean };
type Leave = {
  id: number; employeeId: number; employeeName: string; companyId: number; companyName: string;
  leaveDate: string; leaveTypeLabel: string; memo: string; actorName: string; cancelledAt: string | null;
  cancelledByName: string | null; cancellationReason: string | null; workEventCount: number;
};
type Pagination = { page: number; pageSize: number; total: number; pageCount: number };
type DialogState = { kind: 'REGISTER' | 'UPDATE' | 'CANCEL'; leave?: Leave };

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

export function LeaveManagement() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [date, setDate] = useState('');
  const [company, setCompany] = useState('');
  const [search, setSearch] = useState('');
  const [state, setState] = useState<'ACTIVE' | 'CANCELLED' | 'ALL'>('ACTIVE');
  const [page, setPage] = useState(1);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeLookup, setEmployeeLookup] = useState('');
  const [employeeLoading, setEmployeeLoading] = useState(false);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 30, total: 0, pageCount: 1 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [leaveDate, setLeaveDate] = useState(today());
  const [memo, setMemo] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [conflictWarning, setConflictWarning] = useState('');
  const [requestKey, setRequestKey] = useState('');
  const [filtersReady, setFiltersReady] = useState(false);
  const requestVersion = useRef(0);
  const employeeRequestVersion = useRef(0);
  const dialogKind = dialog?.kind ?? null;
  const dialogPresence = useDialogPresence(dialog);
  const [dialogRef, onDialogKeyDown] = useAccessibleDialog(dialogPresence.mounted, () => {
    if (!saving) setDialog(null);
  }, dialogPresence.value?.leave?.id ?? dialogPresence.value?.kind);

  const query = useMemo(() => {
    const params = new URLSearchParams({ month, state, page: String(page), pageSize: '30' });
    if (date) params.set('date', date);
    if (company) params.set('company', company);
    if (search.trim()) params.set('employee', search.trim());
    return params.toString();
  }, [company, date, month, page, search, state]);

  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const urlMonth = params.get('month');
      const urlDate = params.get('date');
      const urlState = params.get('state');
      setMonth(urlMonth && /^\d{4}-\d{2}$/.test(urlMonth) ? urlMonth : today().slice(0, 7));
      setDate(urlDate && /^\d{4}-\d{2}-\d{2}$/.test(urlDate) ? urlDate : '');
      setCompany(params.get('company') ?? '');
      setSearch(params.get('employee') ?? '');
      setState(urlState === 'CANCELLED' || urlState === 'ALL' ? urlState : 'ACTIVE');
      setPage(Math.max(1, Number(params.get('page') || 1) || 1));
      setFiltersReady(true);
    };
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const load = useCallback(async () => {
    if (!filtersReady) return;
    const version = ++requestVersion.current;
    setLoading(true);
    setLoadError('');
    try {
      const leaveResponse = await fetch(`/api/owner/leaves?${query}`, { cache: 'no-store' });
      if (leaveResponse.status === 401) { window.location.assign('/'); return; }
      const data = await leaveResponse.json().catch(() => ({})) as { items?: Leave[]; companies?: Company[]; pagination?: Pagination; error?: string };
      if (!leaveResponse.ok || !data.items || !data.companies || !data.pagination) throw new Error(data.error ?? '휴가 현황을 불러오지 못했습니다.');
      if (version !== requestVersion.current) return;
      setLeaves(data.items);
      setCompanies(data.companies);
      setPagination(data.pagination);
      const url = new URL(window.location.href);
      url.search = query;
      window.history.replaceState({}, '', url);
    } catch (requestError) {
      if (version === requestVersion.current) setLoadError(requestError instanceof Error ? requestError.message : '휴가 현황을 불러오지 못했습니다.');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [filtersReady, query]);

  useEffect(() => {
    if (!filtersReady) return;
    const timer = window.setTimeout(() => void load(), 220);
    return () => window.clearTimeout(timer);
  }, [filtersReady, load]);

  function openRegister() {
    setDialog({ kind: 'REGISTER' });
    setEmployeeLookup('');
    setEmployees([]);
    setEmployeeId('');
    setLeaveDate(date || today());
    setMemo('');
    setReason('관리자 휴가 등록');
    setFormError('');
    setConflictWarning('');
    setRequestKey(crypto.randomUUID());
  }

  useEffect(() => {
    if (dialogKind !== 'REGISTER') return;
    const timer = window.setTimeout(() => {
      const version = ++employeeRequestVersion.current;
      setEmployeeLoading(true);
      const params = new URLSearchParams({ active: '1', limit: '50' });
      if (company) params.set('company', company);
      if (employeeLookup.trim()) params.set('search', employeeLookup.trim());
      void fetch(`/api/owner/employees?${params.toString()}`, { cache: 'no-store' })
        .then(async (response) => {
          if (response.status === 401) { window.location.assign('/'); return null; }
          const data = await response.json().catch(() => ({})) as { employees?: Employee[]; error?: string };
          if (!response.ok || !data.employees) throw new Error(data.error ?? '직원 검색 결과를 불러오지 못했습니다.');
          return data.employees;
        })
        .then((results) => {
          if (!results || version !== employeeRequestVersion.current) return;
          setEmployees(results);
          setEmployeeId((current) => results.some((employee) => String(employee.id) === current)
            ? current : results[0] ? String(results[0].id) : '');
        })
        .catch((requestError: unknown) => {
          if (version === employeeRequestVersion.current) {
            setFormError(requestError instanceof Error ? requestError.message : '직원을 검색하지 못했습니다.');
          }
        })
        .finally(() => {
          if (version === employeeRequestVersion.current) setEmployeeLoading(false);
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      employeeRequestVersion.current += 1;
    };
  }, [company, dialogKind, employeeLookup]);

  function openExisting(kind: 'UPDATE' | 'CANCEL', leave: Leave) {
    setDialog({ kind, leave });
    setEmployeeId(String(leave.employeeId));
    setLeaveDate(leave.leaveDate);
    setMemo(leave.memo);
    setReason(kind === 'UPDATE' ? '휴가 메모 수정' : '');
    setFormError('');
    setConflictWarning('');
    setRequestKey(crypto.randomUUID());
  }

  async function save(confirmConflict = false) {
    if (!dialog) return;
    setSaving(true);
    setFormError('');
    try {
      const method = dialog.kind === 'REGISTER' ? 'POST' : dialog.kind === 'UPDATE' ? 'PATCH' : 'DELETE';
      const response = await fetch('/api/owner/leaves', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leaveId: dialog.leave?.id, employeeId: Number(employeeId), leaveDate,
          memo, reason, requestKey, confirmConflict }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; requiresConfirmation?: boolean; warning?: string };
      if (response.status === 409 && data.requiresConfirmation) {
        setConflictWarning(data.warning ?? '근무기록과 휴가가 충돌합니다.');
        return;
      }
      if (!response.ok) throw new Error(data.error ?? '휴가 정보를 저장하지 못했습니다.');
      setDialog(null);
      await load();
    } catch (requestError) {
      setFormError(requestError instanceof Error ? requestError.message : '휴가 정보를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  const availableEmployees = employees.filter((employee) => employee.isActive && (!company || employee.companyId === Number(company)));
  const activeDialog = dialogPresence.value;
  return (
    <main className="owner-page leave-page">
      <header className="operations-header"><div><span>LEAVE OPERATIONS</span><h1>휴가관리</h1><p>종일 휴가를 등록하고 변경·취소 이력을 안전하게 보존합니다.</p></div><button className="primary-action" onClick={openRegister} type="button">휴가 등록</button></header>
      <section aria-label="휴가 필터" className="record-filters leave-filters"><label>월<input type="month" value={month} onChange={(event) => { setMonth(event.target.value); setDate(''); setPage(1); }} /></label><label>특정 날짜<input type="date" value={date} onChange={(event) => { setDate(event.target.value); setPage(1); }} /></label><label>회사<select value={company} onChange={(event) => { setCompany(event.target.value); setPage(1); }}><option value="">전체 회사</option>{companies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>직원<input placeholder="직원 이름 검색" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label><label>처리 상태<select value={state} onChange={(event) => { setState(event.target.value as typeof state); setPage(1); }}><option value="ACTIVE">등록 중</option><option value="CANCELLED">취소됨</option><option value="ALL">전체 이력</option></select></label></section>
      {loadError && <div className="load-error" role="alert"><span>{loadError}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      <section className="operations-list" aria-busy={loading}><div className="operations-list-head"><div><h2>휴가 현황</h2><span>{pagination.total}건</span></div></div>{loading && leaves.length === 0 && <div className="empty-state" role="status">휴가 현황을 불러오는 중입니다…</div>}{!loading && !loadError && leaves.length === 0 && <div className="empty-state"><strong>조건에 맞는 휴가가 없습니다.</strong><span>휴가 등록을 누르거나 필터를 변경해 주세요.</span></div>}{leaves.length > 0 && <div className="table-scroll"><table className="operations-table leave-table"><thead><tr><th>날짜 / 직원</th><th>회사</th><th>유형</th><th>메모</th><th>근무 충돌</th><th>상태</th><th>관리</th></tr></thead><tbody>{leaves.map((leave) => <tr key={leave.id}><td><a className="employee-detail-link" href={`/owner/employees/${leave.employeeId}?tab=leave`}>{leave.employeeName}</a><small>{leave.leaveDate}</small></td><td>{leave.companyName}</td><td>{leave.leaveTypeLabel}</td><td>{leave.memo || '—'}</td><td>{leave.workEventCount > 0 ? <span className="health-badge health-leave_conflict">근무 {leave.workEventCount}건</span> : '없음'}</td><td>{leave.cancelledAt ? <span className="cancelled-badge">취소됨</span> : '등록 중'}{leave.cancellationReason && <small>{leave.cancellationReason}</small>}</td><td>{!leave.cancelledAt ? <span className="row-actions"><button onClick={() => openExisting('UPDATE', leave)} type="button">수정</button><button onClick={() => openExisting('CANCEL', leave)} type="button">취소</button></span> : '—'}</td></tr>)}</tbody></table></div>}{pagination.pageCount > 1 && <nav aria-label="페이지 이동" className="pagination"><button disabled={pagination.page <= 1} onClick={() => setPage(pagination.page - 1)} type="button">이전</button><span>{pagination.page} / {pagination.pageCount}</span><button disabled={pagination.page >= pagination.pageCount} onClick={() => setPage(pagination.page + 1)} type="button">다음</button></nav>}</section>
      {activeDialog && <div className="modal-backdrop" data-state={dialogPresence.state} role="presentation"><section aria-labelledby="leave-dialog-title" aria-modal="true" className="simple-modal leave-modal" onKeyDown={onDialogKeyDown} ref={dialogRef} role="dialog" tabIndex={-1}><button aria-label="닫기" className="modal-close" disabled={saving} onClick={() => setDialog(null)} type="button">×</button><span className="modal-eyebrow">{activeDialog.kind === 'REGISTER' ? '휴가 등록' : activeDialog.kind === 'UPDATE' ? '휴가 수정' : '휴가 취소'}</span><h2 id="leave-dialog-title">{activeDialog.leave?.employeeName ?? '종일 휴가 등록'}</h2>{activeDialog.kind === 'REGISTER' ? <><label>직원 검색<input autoComplete="off" placeholder="이름 또는 로그인 아이디" value={employeeLookup} onChange={(event) => setEmployeeLookup(event.target.value)} /></label><label>직원<select aria-busy={employeeLoading} value={employeeId} onChange={(event) => { setEmployeeId(event.target.value); setConflictWarning(''); setRequestKey(crypto.randomUUID()); }}><option value="">{employeeLoading ? '직원 불러오는 중…' : '직원 선택'}</option>{availableEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.companyName}</option>)}</select><small>검색 결과는 최대 50명까지 표시됩니다.</small></label><label>휴가 날짜<input type="date" value={leaveDate} onChange={(event) => { setLeaveDate(event.target.value); setConflictWarning(''); setRequestKey(crypto.randomUUID()); }} /></label></> : <dl className="correction-before"><div><dt>직원</dt><dd>{activeDialog.leave?.employeeName}</dd></div><div><dt>날짜</dt><dd>{activeDialog.leave?.leaveDate}</dd></div></dl>}{activeDialog.kind !== 'CANCEL' && <label>메모<textarea maxLength={300} placeholder="선택 입력" value={memo} onChange={(event) => setMemo(event.target.value)} /></label>}<label className="correction-reason">처리 사유 <span>필수</span><textarea maxLength={300} placeholder="등록·수정·취소 근거를 입력해 주세요." value={reason} onChange={(event) => setReason(event.target.value)} /></label>{conflictWarning && <div className="conflict-warning" role="alert"><strong>근무기록 충돌</strong><span>{conflictWarning}</span></div>}{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button disabled={saving} onClick={() => setDialog(null)} type="button">닫기</button><button className={`primary ${activeDialog.kind === 'CANCEL' ? 'danger' : ''}`} disabled={saving || reason.trim().length < 2 || (activeDialog.kind === 'REGISTER' && !employeeId)} onClick={() => void save(Boolean(conflictWarning))} type="button">{saving ? '저장 중…' : conflictWarning ? '충돌 확인 후 등록' : activeDialog.kind === 'CANCEL' ? '휴가 취소' : '저장'}</button></div></section></div>}
    </main>
  );
}
