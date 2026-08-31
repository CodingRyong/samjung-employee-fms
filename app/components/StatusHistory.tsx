'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { STATUS_LABELS, type OwnerStatusCode } from '@/app/lib/fms-domain';

type HistoryRow = {
  key: string;
  statusDate: string;
  employeeName: string;
  companyId: number;
  companyName: string;
  eventType: string;
  eventLabel: string;
  resultStatus: OwnerStatusCode | null;
  occurredAt: string;
  time: string;
  actorName: string;
  source: string;
  note: string | null;
  isAdminCorrection: boolean;
};
type Company = { id: number; code: string; name: string; status: string };
type HistoryData = { items: HistoryRow[]; companies: Company[] };

const eventTypes = [
  { value: '', label: '전체 이벤트' },
  { value: 'CLOCK_IN', label: '출근' },
  { value: 'OUTSIDE_START', label: '외근 시작' },
  { value: 'OUTSIDE_END', label: '외근 종료' },
  { value: 'CLOCK_OUT', label: '퇴근' },
  { value: 'STATUS_RESET', label: '미등록 수정' },
  { value: 'LEAVE_SET', label: '휴가 등록' },
  { value: 'LEAVE_CANCEL', label: '휴가 취소' },
];

function statusClass(code: OwnerStatusCode) {
  return code.toLowerCase().replaceAll('_', '-');
}

function sourceLabel(source: string) {
  if (source === 'ADMIN') return '관리자';
  if (source === 'MIGRATION') return '기존 기록 이관';
  return '직원';
}

export function StatusHistory() {
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [company, setCompany] = useState(0);
  const [search, setSearch] = useState('');
  const [date, setDate] = useState('');
  const [eventType, setEventType] = useState('');
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState('');
  const requestVersionRef = useRef(0);

  const requestHistory = useCallback(async (signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (date) query.set('date', date);
    if (search.trim()) query.set('employee', search.trim());
    if (company) query.set('companyId', String(company));
    if (eventType) query.set('eventType', eventType);
    const response = await fetch(`/api/owner/history${query.size ? `?${query.toString()}` : ''}`, { cache: 'no-store', signal });
    if (response.status === 401) {
      window.location.assign('/');
      return null;
    }
    const data = await response.json().catch(() => ({})) as Partial<HistoryData> & { error?: string };
    if (!response.ok || !data.items || !data.companies) throw new Error(data.error ?? '상태 기록을 불러오지 못했습니다.');
    return data as HistoryData;
  }, [company, date, eventType, search]);

  const load = useCallback(async (signal?: AbortSignal) => {
    const requestVersion = ++requestVersionRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await requestHistory(signal);
      if (data && requestVersion === requestVersionRef.current) {
        setHistory(data.items);
        setCompanies(data.companies);
        setHasLoaded(true);
      }
    } catch (requestError) {
      if (signal?.aborted || requestVersion !== requestVersionRef.current) return;
      setError(requestError instanceof Error ? requestError.message : '상태 기록을 불러오지 못했습니다.');
    } finally {
      if (requestVersion === requestVersionRef.current) setLoading(false);
    }
  }, [requestHistory]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  return (
    <main className="owner-page">
      <header className="owner-page-head compact"><div><span>상태기록</span><h1>직원 상태 변경 기록</h1><p>직원 이벤트와 관리자 수정 이력을 한곳에서 확인합니다.</p></div></header>
      <section className="history-filters" aria-label="상태 기록 필터">
        <div className="company-filters small"><button aria-pressed={company === 0} className={company === 0 ? 'active' : ''} onClick={() => setCompany(0)} type="button">전체</button>{companies.map((item) => <button aria-pressed={company === item.id} className={company === item.id ? 'active' : ''} key={item.id} onClick={() => setCompany(item.id)} type="button">{item.name}</button>)}</div>
        <div className="history-filter-fields">
          <label><span>날짜</span><input aria-label="기록 날짜" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
          <label><span>이벤트</span><select aria-label="이벤트 유형" value={eventType} onChange={(event) => setEventType(event.target.value)}>{eventTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label className="employee-search"><span aria-hidden="true">⌕</span><input aria-label="직원 이름 검색" placeholder="직원 이름" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        </div>
      </section>
      {error && <div className="load-error" role="alert"><span>{error}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      <section className="employee-list-section history-section">
        <div className="list-toolbar"><div><h2>변경 기록</h2><span>{history.length}건 · 최대 300건</span></div></div>
        <div aria-busy={loading} className={`history-table data-table-motion ${hasLoaded ? 'is-loaded' : ''}`}>
          <div className="history-head"><span>일시</span><span>직원</span><span>회사</span><span>이벤트</span><span>행위자</span><span>출처</span><span>관리자 수정</span></div>
          {loading && !hasLoaded && <div className="empty-list" role="status">상태 기록을 불러오는 중입니다…</div>}
          {hasLoaded && !loading && !error && history.length === 0 && <div className="empty-list">조건에 맞는 상태 기록이 없습니다.</div>}
          {hasLoaded && history.map((item) => <div className="history-row" key={item.key}>
            <span><b>{item.statusDate}</b><small>{item.time}</small></span>
            <span><b>{item.employeeName}</b></span>
            <span>{item.companyName}</span>
            <span><b>{item.eventLabel}</b>{item.resultStatus && <small><em className={`status-badge badge-${statusClass(item.resultStatus)}`}>{STATUS_LABELS[item.resultStatus]}</em></small>}{item.note && <small className="history-note">사유: {item.note}</small>}</span>
            <span>{item.actorName}</span>
            <span>{sourceLabel(item.source)}</span>
            <span>{item.isAdminCorrection ? <em className="admin-correction-badge">관리자 수정</em> : '—'}</span>
          </div>)}
        </div>
      </section>
    </main>
  );
}
