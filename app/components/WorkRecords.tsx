'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RECORD_HEALTH_LABELS, type RecordHealth } from '@/app/lib/attendance-summary';
import { STATUS_LABELS, type OwnerStatusCode, type StatusEventType } from '@/app/lib/fms-domain';
import { useAccessibleDialog } from '@/app/lib/useAccessibleDialog';
import { useDialogPresence } from '@/app/lib/useDialogPresence';

type Company = { id: number; name: string; status: string };
type TimelineEvent = {
  id: number; eventType: StatusEventType; label: string; time: string; source: string;
  companyId: number; companyName: string;
  actorName: string; note: string; siteName: string | null; expectedEndTime: string | null;
  effective: boolean;
  correctable: boolean;
};
type WorkRow = {
  statusDate: string; employeeId: number; employeeName: string; companyId: number; companyName: string;
  firstClockIn: string | null; lastClockOut: string | null; outsideCount: number;
  lastEvent: { eventType: StatusEventType; label: string; time: string } | null;
  status: OwnerStatusCode; statusLabel: string; leave: { type: string; memo: string } | null;
  recordHealth: RecordHealth; recordHealthLabel: string; corrected: boolean; timeline: TimelineEvent[];
};
type CorrectionRow = {
  id: number; statusDate: string; employeeId: number; employeeName: string; companyName: string;
  item: string; before: string; after: string; actorName: string; reason: string; createdTime: string;
};
type Pagination = { page: number; pageSize: number; total: number; pageCount: number };
type WorkResponse = { items: WorkRow[]; companies: Company[]; pagination: Pagination; month?: string; date?: string; error?: string };
type CorrectionResponse = { items: CorrectionRow[]; companies: Company[]; pagination: Pagination; error?: string };
type Tab = 'daily' | 'monthly' | 'corrections';

const eventOptions: { value: StatusEventType; label: string }[] = [
  { value: 'CLOCK_IN', label: '출근' },
  { value: 'OUTSIDE_START', label: '외근 시작' },
  { value: 'OUTSIDE_END', label: '외근 종료' },
  { value: 'CLOCK_OUT', label: '퇴근' },
];

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function parseLocation() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  return {
    tab: tab === 'monthly' || tab === 'corrections' ? tab : 'daily' as Tab,
    date: params.get('date') || today(),
    month: params.get('month') || today().slice(0, 7),
    company: params.get('company') || '',
    employee: params.get('employee') || '',
    employeeId: params.get('employeeId') || '',
    health: params.get('health') || '',
    event: params.get('event') || '',
    status: params.get('status') || '',
    page: Math.max(1, Number(params.get('page') || 1) || 1),
    from: params.get('from') || '',
    to: params.get('to') || '',
    editor: params.get('editor') || '',
    review: params.get('review') === '1' ? '1' : '',
  };
}

export function WorkRecords({ canExport }: { canExport: boolean }) {
  const [filters, setFilters] = useState<ReturnType<typeof parseLocation> | null>(null);
  const [items, setItems] = useState<WorkRow[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRow[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 30, total: 0, pageCount: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<WorkRow | null>(null);
  const [kind, setKind] = useState<'ADD_EVENT' | 'TIME_CORRECTION' | 'STATUS_CORRECTION'>('ADD_EVENT');
  const [eventId, setEventId] = useState('');
  const [eventType, setEventType] = useState<StatusEventType>('CLOCK_OUT');
  const [status, setStatus] = useState<Exclude<OwnerStatusCode, 'LEAVE'>>('OFF_WORK');
  const [time, setTime] = useState('18:00');
  const [siteName, setSiteName] = useState('');
  const [expectedEndTime, setExpectedEndTime] = useState('16:00');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [conflictWarning, setConflictWarning] = useState('');
  const [correctionRequestKey, setCorrectionRequestKey] = useState('');
  const [confirmedFingerprint, setConfirmedFingerprint] = useState('');
  const requestVersion = useRef(0);
  const selectedDialog = useDialogPresence(selected);
  const [dialogRef, onDialogKeyDown] = useAccessibleDialog(selectedDialog.mounted, () => {
    if (!saving) setSelected(null);
  }, selectedDialog.value?.employeeId);

  useEffect(() => {
    const sync = () => setFilters(parseLocation());
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const updateFilters = useCallback((updates: Partial<NonNullable<typeof filters>>) => {
    setFilters((current) => {
      if (!current) return current;
      const next = { ...current, ...updates };
      const params = new URLSearchParams();
      params.set('tab', next.tab);
      if (next.tab === 'daily') params.set('date', next.date);
      if (next.tab === 'monthly') params.set('month', next.month);
      if (next.company) params.set('company', next.company);
      if (next.employee) params.set('employee', next.employee);
      if (next.employeeId) params.set('employeeId', next.employeeId);
      if (next.health) params.set('health', next.health);
      if (next.event) params.set('event', next.event);
      if (next.status) params.set('status', next.status);
      if (next.from) params.set('from', next.from);
      if (next.to) params.set('to', next.to);
      if (next.editor) params.set('editor', next.editor);
      if (next.review) params.set('review', '1');
      if (next.page > 1) params.set('page', String(next.page));
      window.history.replaceState({}, '', `/owner/history?${params.toString()}`);
      return next;
    });
  }, []);

  const query = useMemo(() => {
    if (!filters) return '';
    const params = new URLSearchParams({ view: filters.tab });
    if (filters.tab === 'daily') params.set('date', filters.date);
    if (filters.tab === 'monthly') params.set('month', filters.month);
    for (const [name, value] of Object.entries({ company: filters.company, employee: filters.employee,
      employeeId: filters.employeeId, health: filters.health, event: filters.event, status: filters.status,
      from: filters.from, to: filters.to, editor: filters.editor, review: filters.review })) if (value) params.set(name, value);
    params.set('page', String(filters.page));
    params.set('pageSize', '30');
    return params.toString();
  }, [filters]);

  const load = useCallback(async () => {
    if (!query || !filters) return;
    const version = ++requestVersion.current;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/owner/work-records?${query}`, { cache: 'no-store' });
      if (response.status === 401) { window.location.assign('/'); return; }
      const data = await response.json().catch(() => ({})) as WorkResponse | CorrectionResponse;
      if (!response.ok || !Array.isArray(data.items) || !data.pagination) throw new Error(data.error ?? '근무기록을 불러오지 못했습니다.');
      if (version !== requestVersion.current) return;
      setCompanies(data.companies ?? []);
      setPagination(data.pagination);
      if (filters.tab === 'corrections') { setCorrections(data.items as CorrectionRow[]); setItems([]); }
      else { setItems(data.items as WorkRow[]); setCorrections([]); }
    } catch (requestError) {
      if (version === requestVersion.current) setError(requestError instanceof Error ? requestError.message : '근무기록을 불러오지 못했습니다.');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [filters, query]);

  useEffect(() => {
    if (!query) return;
    const timer = window.setTimeout(() => void load(), 220);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  function openCorrection(row: WorkRow) {
    const lastCorrectable = row.timeline.findLast((event) => event.correctable);
    setSelected(row);
    setKind(row.recordHealth === 'MISSING_CLOCK_OUT' || row.recordHealth === 'OPEN_OUTSIDE'
      ? 'ADD_EVENT' : lastCorrectable ? 'TIME_CORRECTION' : 'STATUS_CORRECTION');
    setEventId(String(lastCorrectable?.id ?? ''));
    setEventType(row.recordHealth === 'OPEN_OUTSIDE' ? 'OUTSIDE_END' : 'CLOCK_OUT');
    setStatus(row.status === 'LEAVE' ? 'UNREGISTERED' : row.status);
    setTime(row.recordHealth === 'MISSING_CLOCK_OUT' ? '18:00' : row.lastEvent?.time ?? '09:00');
    setSiteName('');
    setExpectedEndTime('16:00');
    setReason('');
    setFormError('');
    setConflictWarning('');
    setCorrectionRequestKey(crypto.randomUUID());
    setConfirmedFingerprint('');
  }

  async function submitCorrection(confirmConflict = false) {
    if (!selected) return;
    setSaving(true);
    setFormError('');
    try {
      const response = await fetch('/api/owner/work-records/corrections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, employeeId: selected.employeeId, statusDate: selected.statusDate,
          eventId: Number(eventId), eventType, status, time, siteName, expectedEndTime, reason,
          requestKey: correctionRequestKey, confirmConflict }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; requiresConfirmation?: boolean; warning?: string };
      if (response.status === 409 && data.requiresConfirmation) {
        setConflictWarning(data.warning ?? '충돌 가능성을 확인해 주세요.');
        return;
      }
      if (!response.ok) throw new Error(data.error ?? '근무기록을 정정하지 못했습니다.');
      setSelected(null);
      await load();
    } catch (requestError) {
      setFormError(requestError instanceof Error ? requestError.message : '근무기록을 정정하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  if (!filters) return <main className="owner-page"><div className="empty-state" role="status">근무기록을 준비하고 있습니다…</div></main>;
  const tab = filters.tab;
  const exportParams = new URLSearchParams({ month: filters.month });
  if (filters.company) exportParams.set('company', filters.company);
  if (filters.employee) exportParams.set('employee', filters.employee);
  const dialogRow = selectedDialog.value;
  const correctionFingerprint = JSON.stringify({ kind, eventId, eventType, status, time,
    siteName, expectedEndTime, reason: reason.trim() });
  const correctionConfirmed = Boolean(dialogRow) && confirmedFingerprint === correctionFingerprint;

  return (
    <main className="owner-page records-page">
      <header className="operations-header"><div><span>ADMIN OPERATIONS</span><h1>근무기록</h1><p>일별 기록을 검토하고 필요한 경우 원본을 보존한 채 정정합니다.</p></div><a className="secondary-action" href="/owner/leaves">휴가 등록</a></header>
      <nav aria-label="근무기록 보기" className="record-tabs">
        <a aria-current={tab === 'daily' ? 'page' : undefined} className={tab === 'daily' ? 'active' : ''} href="/owner/history?tab=daily">일별 기록</a>
        <a aria-current={tab === 'monthly' ? 'page' : undefined} className={tab === 'monthly' ? 'active' : ''} href={`/owner/history?tab=monthly&month=${filters.month}`}>월별 현황</a>
        <a aria-current={tab === 'corrections' ? 'page' : undefined} className={tab === 'corrections' ? 'active' : ''} href="/owner/history?tab=corrections">수정 이력</a>
      </nav>

      <section className="record-filters" aria-label="근무기록 필터">
        {tab === 'daily' && <label>날짜<input type="date" value={filters.date} onChange={(event) => updateFilters({ date: event.target.value, page: 1 })} /></label>}
        {tab === 'monthly' && <label>월<input type="month" value={filters.month} onChange={(event) => updateFilters({ month: event.target.value, from: '', to: '', page: 1 })} /></label>}
        {tab === 'corrections' && <><label>시작일<input type="date" value={filters.from} onChange={(event) => updateFilters({ from: event.target.value, page: 1 })} /></label><label>종료일<input type="date" value={filters.to} onChange={(event) => updateFilters({ to: event.target.value, page: 1 })} /></label></>}
        <label>회사<select value={filters.company} onChange={(event) => updateFilters({ company: event.target.value, page: 1 })}><option value="">전체 회사</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label>
        <label>직원<input placeholder="이름 또는 아이디" value={filters.employee} onChange={(event) => updateFilters({ employee: event.target.value, employeeId: '', page: 1 })} /></label>
        {tab !== 'corrections' && <>
          <label>기록 상태<select value={filters.health} onChange={(event) => updateFilters({ health: event.target.value, page: 1 })}><option value="">전체 상태</option>{Object.entries(RECORD_HEALTH_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>이벤트<select value={filters.event} onChange={(event) => updateFilters({ event: event.target.value, page: 1 })}><option value="">전체 이벤트</option>{eventOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label>최종 상태<select value={filters.status} onChange={(event) => updateFilters({ status: event.target.value, page: 1 })}><option value="">전체 최종 상태</option>{(['UNREGISTERED', 'WORKING', 'OUTSIDE', 'OFF_WORK', 'LEAVE'] as const).map((code) => <option key={code} value={code}>{STATUS_LABELS[code]}</option>)}</select></label>
          <label className="review-filter"><input checked={filters.review === '1'} onChange={(event) => updateFilters({ review: event.target.checked ? '1' : '', page: 1 })} type="checkbox" />확인 필요만</label>
        </>}
        {tab === 'corrections' && <label>수정자<input placeholder="관리자 이름" value={filters.editor} onChange={(event) => updateFilters({ editor: event.target.value, page: 1 })} /></label>}
        {tab === 'monthly' && canExport && <a className="export-button" href={`/api/owner/work-records/export?${exportParams.toString()}`}>Excel 내보내기</a>}
      </section>

      {error && <div className="load-error" role="alert"><span>{error}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      <section className="operations-list" aria-busy={loading}>
        <div className="operations-list-head"><div><h2>{tab === 'daily' ? '일별 근무 기록' : tab === 'monthly' ? '월별 근무 현황' : '관리자 수정 이력'}</h2><span>{pagination.total}건</span></div></div>
        {loading && items.length === 0 && corrections.length === 0 && <div className="empty-state" role="status">기록을 불러오는 중입니다…</div>}
        {!loading && !error && tab !== 'corrections' && items.length === 0 && <div className="empty-state"><strong>표시할 근무기록이 없습니다.</strong><span>필터를 변경하거나 다른 날짜를 선택해 주세요.</span></div>}
        {!loading && !error && tab === 'corrections' && corrections.length === 0 && <div className="empty-state"><strong>정정 이력이 없습니다.</strong><span>관리자 정정을 실행하면 원본과 결과가 이곳에 기록됩니다.</span></div>}
        {tab !== 'corrections' && items.length > 0 && <div className="table-scroll"><table className="operations-table"><thead><tr><th>날짜 / 직원</th><th>회사</th><th>최초 출근</th><th>외근</th><th>최종 퇴근</th><th>최종 상태</th><th>기록 상태</th><th>관리</th></tr></thead><tbody>{items.map((row) => <tr key={`${row.employeeId}-${row.statusDate}`}><td><a className="employee-detail-link" href={`/owner/employees/${row.employeeId}`}>{row.employeeName}</a><small>{row.statusDate}</small></td><td>{row.companyName}</td><td>{row.firstClockIn ?? '—'}</td><td>{row.outsideCount ? `${row.outsideCount}회` : '—'}</td><td>{row.lastClockOut ?? '—'}</td><td><span className="plain-status">{row.statusLabel}</span></td><td><span className={`health-badge health-${row.recordHealth.toLowerCase()}`}>{row.recordHealthLabel}</span>{row.corrected && row.recordHealth !== 'ADMIN_CORRECTED' && <small>관리자 정정 포함</small>}</td><td><button className="table-action" onClick={() => openCorrection(row)} type="button">검토·정정</button></td></tr>)}</tbody></table></div>}
        {tab !== 'corrections' && items.map((row) => row.timeline.length > 0 && <details className="record-timeline" key={`timeline-${row.employeeId}-${row.statusDate}`}><summary>{row.statusDate} · {row.employeeName} 이벤트 {row.timeline.length}건 보기</summary><ol>{row.timeline.map((event) => <li className={!event.effective ? 'superseded' : ''} key={event.id}><time>{event.time}</time><strong>{event.label}</strong><span>{event.companyName} · {event.actorName} · {event.source === 'ADMIN' ? '관리자' : event.source === 'MIGRATION' ? '기존 이관' : '직원'}{!event.effective ? ' · 정정 전 원본' : ''}</span>{event.siteName && <small>{event.siteName} · 종료예정 {event.expectedEndTime}</small>}</li>)}</ol></details>)}
        {tab === 'corrections' && corrections.length > 0 && <div className="table-scroll"><table className="operations-table correction-table"><thead><tr><th>날짜 / 직원</th><th>회사</th><th>정정 항목</th><th>변경 전</th><th>변경 후</th><th>수정자</th><th>사유</th></tr></thead><tbody>{corrections.map((row) => <tr key={row.id}><td><a className="employee-detail-link" href={`/owner/employees/${row.employeeId}`}>{row.employeeName}</a><small>{row.statusDate} · {row.createdTime}</small></td><td>{row.companyName}</td><td>{row.item}</td><td>{row.before}</td><td>{row.after}</td><td>{row.actorName}</td><td>{row.reason}</td></tr>)}</tbody></table></div>}
        {pagination.pageCount > 1 && <nav aria-label="페이지 이동" className="pagination"><button disabled={pagination.page <= 1} onClick={() => updateFilters({ page: pagination.page - 1 })} type="button">이전</button><span>{pagination.page} / {pagination.pageCount}</span><button disabled={pagination.page >= pagination.pageCount} onClick={() => updateFilters({ page: pagination.page + 1 })} type="button">다음</button></nav>}
      </section>

      {dialogRow && <div className="modal-backdrop" data-state={selectedDialog.state} role="presentation"><section aria-labelledby="correction-title" aria-modal="true" className="simple-modal correction-modal" onKeyDown={onDialogKeyDown} ref={dialogRef} role="dialog" tabIndex={-1}><button aria-label="닫기" className="modal-close" disabled={saving} onClick={() => setSelected(null)} type="button">×</button><span className="modal-eyebrow">근무기록 정정</span><h2 id="correction-title">{dialogRow.employeeName} · {dialogRow.statusDate}</h2><dl className="correction-before"><div><dt>현재 상태</dt><dd>{dialogRow.statusLabel}</dd></div><div><dt>기록 상태</dt><dd>{dialogRow.recordHealthLabel}</dd></div></dl><fieldset className="correction-kind"><legend>정정 방식</legend><label><input checked={kind === 'ADD_EVENT'} name="kind" onChange={() => setKind('ADD_EVENT')} type="radio" />누락 이벤트 추가</label><label><input checked={kind === 'TIME_CORRECTION'} name="kind" onChange={() => setKind('TIME_CORRECTION')} type="radio" />이벤트 시간 정정</label><label><input checked={kind === 'STATUS_CORRECTION'} name="kind" onChange={() => setKind('STATUS_CORRECTION')} type="radio" />최종 상태 정정</label></fieldset>{kind === 'TIME_CORRECTION' && <label>정정할 이벤트<select value={eventId} onChange={(event) => { const target = dialogRow.timeline.find((item) => item.id === Number(event.target.value)); setEventId(event.target.value); if (target) setTime(target.time); }}>{dialogRow.timeline.filter((event) => event.correctable).map((event) => <option key={event.id} value={event.id}>{event.label} · {event.time}</option>)}</select></label>}{kind === 'ADD_EVENT' && <label>추가 이벤트<select value={eventType} onChange={(event) => setEventType(event.target.value as StatusEventType)}>{eventOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>}{kind === 'STATUS_CORRECTION' && <label>변경 상태<select value={status} onChange={(event) => setStatus(event.target.value as Exclude<OwnerStatusCode, 'LEAVE'>)}>{(['UNREGISTERED', 'WORKING', 'OUTSIDE', 'OFF_WORK'] as const).map((code) => <option key={code} value={code}>{STATUS_LABELS[code]}</option>)}</select></label>}<label>적용 시간<input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label>{((kind === 'ADD_EVENT' && eventType === 'OUTSIDE_START') || (kind === 'STATUS_CORRECTION' && status === 'OUTSIDE')) && <div className="outside-fields"><label>현장명<input maxLength={80} value={siteName} onChange={(event) => setSiteName(event.target.value)} /></label><label>예상 종료시간<input type="time" value={expectedEndTime} onChange={(event) => setExpectedEndTime(event.target.value)} /></label></div>}<label className="correction-reason">정정 사유 <span>필수</span><textarea maxLength={300} placeholder="원본과 변경 근거를 남겨 주세요." value={reason} onChange={(event) => setReason(event.target.value)} /></label>{correctionConfirmed && <div className="correction-confirm" role="status"><strong>근무기록을 수정하시겠습니까?</strong><span>원본 기록은 보존되며 변경 내용·수정자·사유가 이력에 남습니다.</span></div>}{conflictWarning && <div className="conflict-warning" role="alert"><strong>충돌 확인 필요</strong><span>{conflictWarning}</span></div>}{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button disabled={saving} onClick={() => { if (correctionConfirmed) setConfirmedFingerprint(''); else setSelected(null); }} type="button">{correctionConfirmed ? '내용 다시 보기' : '취소'}</button><button className="primary" disabled={saving || reason.trim().length < 2 || (kind === 'TIME_CORRECTION' && !eventId)} onClick={() => { if (correctionConfirmed) void submitCorrection(Boolean(conflictWarning)); else setConfirmedFingerprint(correctionFingerprint); }} type="button">{saving ? '저장 중…' : conflictWarning ? '충돌 확인 후 저장' : correctionConfirmed ? '수정 확인' : '정정 저장'}</button></div></section></div>}
    </main>
  );
}
