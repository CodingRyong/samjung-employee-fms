'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { STATUS_LABELS, type OwnerStatusCode } from '@/app/lib/fms-domain';

type HistoryRow = {
  id: number; userId: number; name: string; companyId: number; companyName: string;
  date: string; time: string; status: OwnerStatusCode; siteName: string | null;
  expectedEndTime: string | null; changedBy: string;
};

const companies = [
  { id: 0, name: '전체' }, { id: 1, name: '삼정건설이엔지' },
  { id: 2, name: '삼정이엔씨건축사사무소' }, { id: 3, name: '삼정이엔엠' },
];

export function StatusHistory() {
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [company, setCompany] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState('');

  const requestHistory = useCallback(async () => {
    const response = await fetch('/api/owner/history', { cache: 'no-store' });
    if (response.status === 401) {
      window.location.assign('/');
      return null;
    }
    const data = await response.json().catch(() => ({})) as { history?: HistoryRow[]; error?: string };
    if (!response.ok || !data.history) throw new Error(data.error ?? '상태 기록을 불러오지 못했습니다.');
    return data.history;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await requestHistory();
      if (data) {
        setHistory(data);
        setHasLoaded(true);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '상태 기록을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [requestHistory]);

  useEffect(() => {
    let cancelled = false;
    requestHistory()
      .then((data) => {
        if (!cancelled && data) {
          setHistory(data);
          setHasLoaded(true);
        }
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setError(requestError instanceof Error ? requestError.message : '상태 기록을 불러오지 못했습니다.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [requestHistory]);

  const filtered = useMemo(
    () => history.filter((item) => (company === 0 || item.companyId === company) && item.name.includes(search.trim())),
    [company, history, search],
  );

  return (
    <main className="owner-page">
      <header className="owner-page-head compact"><div><span>상태기록</span><h1>직원 상태 변경 기록</h1><p>직원 또는 사장님이 변경한 상태를 시간순으로 확인합니다.</p></div></header>
      <section className="history-filters"><div className="company-filters small">{companies.map((item) => <button aria-pressed={company === item.id} className={company === item.id ? 'active' : ''} key={item.id} onClick={() => setCompany(item.id)} type="button">{item.name}</button>)}</div><label className="employee-search"><span aria-hidden="true">⌕</span><input aria-label="직원 이름 검색" placeholder="직원 이름 검색" value={search} onChange={(event) => setSearch(event.target.value)} /></label></section>
      {error && <div className="load-error" role="alert"><span>{error}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      <section className="employee-list-section history-section"><div className="list-toolbar"><div><h2>최근 변경 기록</h2><span>최대 300건</span></div></div><div aria-busy={loading && !hasLoaded} className={`history-table data-table-motion ${hasLoaded ? 'is-loaded' : ''}`}><div className="history-head"><span>일시</span><span>직원</span><span>회사</span><span>변경상태</span><span>외근 정보</span><span>변경자</span></div>{loading && !hasLoaded && <div className="empty-list" role="status">상태 기록을 불러오는 중입니다…</div>}{hasLoaded && !error && filtered.length === 0 && <div className="empty-list">상태 변경 기록이 없습니다.</div>}{hasLoaded && filtered.map((item) => <div className="history-row" key={item.id}><span><b>{item.date}</b><small>{item.time}</small></span><span><b>{item.name}</b></span><span>{item.companyName}</span><span><em className={`status-badge badge-${item.status.toLowerCase()}`}>{STATUS_LABELS[item.status]}</em></span><span>{item.siteName ? <><b>{item.siteName}</b><small>예상 {item.expectedEndTime}</small></> : '—'}</span><span>{item.changedBy}</span></div>)}</div></section>
    </main>
  );
}
