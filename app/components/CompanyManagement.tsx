'use client';

import { useCallback, useEffect, useState } from 'react';

type Company = {
  id: number; code: string; name: string; status: 'ACTIVE' | 'INACTIVE'; employeeCount: number;
};

export function CompanyManagement() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const response = await fetch('/api/owner/companies', { cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as { companies?: Company[]; error?: string };
    if (!response.ok || !data.companies) throw new Error(data.error ?? '회사 정보를 불러오지 못했습니다.');
    setCompanies(data.companies);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().catch((issue: unknown) => setError(issue instanceof Error ? issue.message : '회사 정보를 불러오지 못했습니다.'));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function add() {
    setSaving(true); setError('');
    try {
      const response = await fetch('/api/owner/companies', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, code, requestKey: crypto.randomUUID() }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '회사를 추가하지 못했습니다.');
      setName(''); setCode(''); await load();
    } catch (issue) { setError(issue instanceof Error ? issue.message : '회사를 추가하지 못했습니다.'); }
    finally { setSaving(false); }
  }

  async function edit(company: Company) {
    const nextName = window.prompt('회사명을 입력하세요.', company.name)?.trim();
    if (!nextName) return;
    const nextStatus = window.confirm(company.status === 'ACTIVE' ? '회사를 비활성화할까요?' : '회사를 다시 활성화할까요?')
      ? company.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' : company.status;
    const reason = window.prompt('변경 사유를 입력하세요.')?.trim();
    if (!reason) return;
    setSaving(true); setError('');
    try {
      const response = await fetch('/api/owner/companies', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: company.id, name: nextName, status: nextStatus, reason, requestKey: crypto.randomUUID() }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '회사 정보를 변경하지 못했습니다.');
      await load();
    } catch (issue) { setError(issue instanceof Error ? issue.message : '회사 정보를 변경하지 못했습니다.'); }
    finally { setSaving(false); }
  }

  return <main className="owner-page">
    <header className="owner-page-head compact"><div><span>회사관리</span><h1>조직 내 회사</h1><p>회사 추가, 회사명 수정, 비활성화를 관리합니다. 기록은 삭제되지 않습니다.</p></div></header>
    {error && <div className="load-error" role="alert"><span>{error}</span></div>}
    <section className="company-create-bar"><label>회사명<input value={name} onChange={(event) => setName(event.target.value)} /></label><label>회사 코드<input placeholder="COMPANY_CODE" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} /></label><button disabled={saving || !name.trim() || !code.trim()} onClick={() => void add()} type="button">회사 추가</button></section>
    <section className="company-management-list">{companies.map((company) => <article key={company.id}><div><strong>{company.name}</strong><span>{company.code}</span></div><dl><div><dt>직원</dt><dd>{company.employeeCount}명</dd></div><div><dt>상태</dt><dd>{company.status === 'ACTIVE' ? '운영 중' : '비활성'}</dd></div></dl><button disabled={saving} onClick={() => void edit(company)} type="button">수정</button></article>)}</section>
  </main>;
}
