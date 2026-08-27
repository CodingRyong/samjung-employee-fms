'use client';

import { useEffect, useMemo, useState } from 'react';

type HistoryRow = { id: number; userId: number; name: string; companyId: number; companyName: string; date: string; time: string; status: 'WORK' | 'OUTSIDE' | 'LEAVE'; siteName: string | null; expectedEndTime: string | null; changedBy: string };
const labels = { WORK: '출근', OUTSIDE: '외근', LEAVE: '휴가' } as const;
const companies = [{ id: 0, name: '전체' }, { id: 1, name: '삼정건설이엔지' }, { id: 2, name: '삼정이엔씨건축사사무소' }, { id: 3, name: '삼정이엔엠' }];

export function StatusHistory() {
  const [history, setHistory] = useState<HistoryRow[]>([]); const [company, setCompany] = useState(0); const [search, setSearch] = useState('');
  useEffect(() => { void fetch('/api/owner/history', { cache: 'no-store' }).then(async (response) => { if (response.status === 401) return window.location.assign('/'); if (response.ok) setHistory(((await response.json()) as { history: HistoryRow[] }).history); }); }, []);
  const filtered = useMemo(() => history.filter((item) => (company === 0 || item.companyId === company) && item.name.includes(search.trim())), [company, history, search]);
  return (
    <main className="owner-page">
      <header className="owner-page-head compact"><div><span>상태기록</span><h1>직원 상태 변경 기록</h1><p>직원 또는 사장님이 변경한 상태를 시간순으로 확인합니다.</p></div></header>
      <section className="history-filters"><div className="company-filters small">{companies.map((item) => <button className={company === item.id ? 'active' : ''} key={item.id} onClick={() => setCompany(item.id)} type="button">{item.name}</button>)}</div><label className="employee-search"><span>⌕</span><input aria-label="직원 이름 검색" placeholder="직원 이름 검색" value={search} onChange={(event) => setSearch(event.target.value)} /></label></section>
      <section className="employee-list-section history-section"><div className="list-toolbar"><div><h2>최근 변경 기록</h2><span>최대 300건</span></div></div><div className="history-table"><div className="history-head"><span>일시</span><span>직원</span><span>회사</span><span>변경상태</span><span>외근 정보</span><span>변경자</span></div>{filtered.length === 0 && <div className="empty-list">상태 변경 기록이 없습니다.</div>}{filtered.map((item) => <div className="history-row" key={item.id}><span><b>{item.date}</b><small>{item.time}</small></span><span><b>{item.name}</b></span><span>{item.companyName}</span><span><em className={`status-badge badge-${item.status.toLowerCase()}`}>{labels[item.status]}</em></span><span>{item.siteName ? <><b>{item.siteName}</b><small>예상 {item.expectedEndTime}</small></> : '—'}</span><span>{item.changedBy}</span></div>)}</div></section>
    </main>
  );
}
