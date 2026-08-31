'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AppUser } from '@/db/simple-service';

type Organization = {
  id: number; name: string; slug: string; status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  timezone: string; companyCount: number; activeEmployeeCount: number; adminCount: number;
};

const blankForm = {
  name: '', slug: '', companyName: '', adminName: '', adminLoginId: '', adminPassword: '',
};

export function PlatformAdmin({ user }: { user: AppUser }) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [form, setForm] = useState(blankForm);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch('/api/platform/organizations', { cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as { organizations?: Organization[]; error?: string };
    if (!response.ok || !data.organizations) throw new Error(data.error ?? '조직을 불러오지 못했습니다.');
    setOrganizations(data.organizations);
    setLoaded(true);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().catch((issue: unknown) => setError(issue instanceof Error ? issue.message : '조직을 불러오지 못했습니다.'));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function create() {
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/platform/organizations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, timezone: 'Asia/Seoul', requestKey: crypto.randomUUID() }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '조직을 생성하지 못했습니다.');
      setForm(blankForm);
      setCreating(false);
      await load();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : '조직을 생성하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(organization: Organization, status: Organization['status']) {
    const reason = window.prompt(`${organization.name} 조직을 ${status} 상태로 변경하는 사유를 입력하세요.`)?.trim();
    if (!reason) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/platform/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: organization.id, status, reason, requestKey: crypto.randomUUID() }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '상태를 변경하지 못했습니다.');
      await load();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : '상태를 변경하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/');
  }

  return <main className="platform-page">
    <header className="platform-header">
      <div><span>PLATFORM ADMIN</span><h1>FMS 조직 관리</h1><p>고객 조직의 생성과 운영 상태만 관리합니다.</p></div>
      <div className="platform-account"><span>{user.name}</span><a href="/owner">삼정 운영 화면</a><button onClick={logout} type="button">로그아웃</button></div>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    <section className="platform-toolbar"><div><strong>조직 {organizations.length}개</strong><span>회사·직원 수는 각 조직 범위에서 계산됩니다.</span></div><button className="wide-primary" onClick={() => setCreating((value) => !value)} type="button">{creating ? '생성 닫기' : '새 조직 생성'}</button></section>
    {creating && <section className="platform-create" aria-label="새 조직 생성">
      <h2>새 고객 조직</h2>
      <div className="platform-form-grid">
        <label>조직명<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>조직 식별자<input placeholder="test-construction" value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value.toLowerCase() })} /></label>
        <label>첫 회사명<input value={form.companyName} onChange={(event) => setForm({ ...form, companyName: event.target.value })} /></label>
        <label>첫 관리자 이름<input value={form.adminName} onChange={(event) => setForm({ ...form, adminName: event.target.value })} /></label>
        <label>첫 관리자 아이디<input autoComplete="username" value={form.adminLoginId} onChange={(event) => setForm({ ...form, adminLoginId: event.target.value.toLowerCase() })} /></label>
        <label>초기 비밀번호<input autoComplete="new-password" type="password" value={form.adminPassword} onChange={(event) => setForm({ ...form, adminPassword: event.target.value })} /></label>
      </div>
      <button className="wide-primary" disabled={saving || Object.values(form).some((value) => !value.trim())} onClick={() => void create()} type="button">{saving ? '생성 중…' : '조직·회사·관리자 함께 생성'}</button>
    </section>}
    <section className="platform-list" aria-busy={!loaded}>
      {!loaded && <p>조직을 불러오는 중입니다…</p>}
      {organizations.map((organization) => <article className={selected === organization.id ? 'selected' : ''} key={organization.id}>
        <button className="platform-org-main" onClick={() => setSelected(selected === organization.id ? null : organization.id)} type="button"><span><b>{organization.name}</b><small>{organization.slug} · {organization.timezone}</small></span><em className={`organization-status status-${organization.status.toLowerCase()}`}>{organization.status}</em></button>
        <dl><div><dt>회사</dt><dd>{organization.companyCount}</dd></div><div><dt>활성 직원</dt><dd>{organization.activeEmployeeCount}</dd></div><div><dt>조직 관리자</dt><dd>{organization.adminCount}</dd></div></dl>
        {selected === organization.id && <div className="platform-status-actions"><span>운영 상태 변경</span>{(['ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const).map((status) => <button disabled={saving || organization.status === status} key={status} onClick={() => void changeStatus(organization, status)} type="button">{status}</button>)}</div>}
      </article>)}
    </section>
  </main>;
}
