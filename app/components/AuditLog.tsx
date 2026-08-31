'use client';

import { useEffect, useState } from 'react';

type AuditItem = {
  id: number; companyName: string | null; targetType: string; targetId: number; action: string;
  reason: string; actorName: string; createdAt: string; time: string;
};

export function AuditLog() {
  const [items, setItems] = useState<AuditItem[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/owner/audit', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as { items?: AuditItem[]; error?: string };
        if (!response.ok || !data.items) throw new Error(data.error ?? '감사 기록을 불러오지 못했습니다.');
        setItems(data.items); setLoaded(true);
      }).catch((issue: unknown) => {
        if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : '감사 기록을 불러오지 못했습니다.');
      });
    return () => controller.abort();
  }, []);
  return <main className="owner-page">
    <header className="owner-page-head compact"><div><span>감사로그</span><h1>관리 작업 감사 기록</h1><p>조직 안에서 수행된 계정·상태·회사 변경 기록입니다.</p></div></header>
    {error && <div className="load-error" role="alert"><span>{error}</span></div>}
    <section className="audit-list" aria-busy={!loaded}>{!loaded && !error && <p>감사 기록을 불러오는 중입니다…</p>}{items.map((item) => <article key={item.id}><time dateTime={item.createdAt}>{item.createdAt.slice(0, 10)} {item.time}</time><div><strong>{item.action}</strong><span>{item.targetType} #{item.targetId}{item.companyName ? ` · ${item.companyName}` : ''}</span><p>{item.reason}</p></div><em>{item.actorName}</em></article>)}</section>
  </main>;
}
