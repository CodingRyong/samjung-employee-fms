'use client';

import { usePathname } from 'next/navigation';
import type { AppUser } from '@/db/simple-service';

const nav = [
  ['오늘 직원현황', '/owner'], ['직원관리', '/owner/employees'], ['상태기록', '/owner/history'],
] as const;

export function OwnerFrame({ user, children }: { user: AppUser; children: React.ReactNode }) {
  const pathname = usePathname();
  async function logout() { await fetch('/api/auth/logout', { method: 'POST' }); window.location.assign('/'); }
  return (
    <div className="owner-app">
      <aside className="owner-sidebar">
        <div className="owner-brand"><span className="brand-mark light">SJ</span><div><strong>삼정 직원현황</strong><small>OWNER</small></div></div>
        <nav aria-label="관리자 메뉴">{nav.map(([label, href], index) => <a className={pathname === href ? 'active' : ''} href={href} key={href}><span>{index + 1}</span>{label}</a>)}</nav>
        <div className="owner-account"><span>{user.name.slice(0, 1)}</span><div><strong>{user.name}</strong><small>최고관리자</small></div><button aria-label="로그아웃" onClick={logout} type="button">나가기</button></div>
      </aside>
      <div className="owner-workspace">
        <header className="owner-mobile-header"><div className="owner-brand"><span className="brand-mark">SJ</span><strong>삼정 직원현황</strong></div><button onClick={logout} type="button">로그아웃</button></header>
        <nav className="owner-mobile-nav" aria-label="관리자 메뉴">{nav.map(([label, href]) => <a className={pathname === href ? 'active' : ''} href={href} key={href}>{label}</a>)}</nav>
        {children}
      </div>
    </div>
  );
}
