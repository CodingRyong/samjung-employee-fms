'use client';

import { usePathname } from 'next/navigation';
import type { AppUser } from '@/db/simple-service';

const nav = [
  ['오늘 직원현황', '/owner'], ['직원관리', '/owner/employees'],
  ['근무기록', '/owner/history'], ['휴가관리', '/owner/leaves'],
] as const;

type SidebarItemProps = {
  active: boolean;
  badge?: number;
  href: string;
  label: string;
};

function isActivePath(pathname: string, href: string) {
  return href === '/owner' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

function OwnerBrand() {
  return (
    <div className="owner-brand">
      <span aria-hidden="true" className="owner-brand-logo" />
      <div className="owner-brand-copy">
        <strong className="owner-brand-title">삼정 FMS</strong>
        <small className="owner-brand-role">OWNER</small>
      </div>
    </div>
  );
}

function SidebarItem({ active, badge, href, label }: SidebarItemProps) {
  return (
    <a
      aria-current={active ? 'page' : undefined}
      className={`owner-sidebar-item${active ? ' active' : ''}`}
      href={href}
    >
      {badge !== undefined && <span aria-hidden="true" className="owner-sidebar-badge">{badge}</span>}
      <span className="owner-sidebar-label">{label}</span>
    </a>
  );
}

export function OwnerFrame({ user, children }: { user: AppUser; children: React.ReactNode }) {
  const pathname = usePathname();
  const roleLabel = user.role === 'PLATFORM_ADMIN' ? 'PLATFORM ADMIN' : 'ORG ADMIN';
  async function logout() { await fetch('/api/auth/logout', { method: 'POST' }); window.location.assign('/'); }
  return (
    <div className="owner-app">
      <aside className="owner-sidebar">
        <OwnerBrand />
        <p className="owner-organization-context"><span>현재 조직</span><strong>{user.organizationName}</strong></p>
        <nav aria-label="관리자 메뉴" className="owner-sidebar-menu">{nav.map(([label, href], index) => <SidebarItem active={isActivePath(pathname, href)} badge={index + 1} href={href} key={href} label={label} />)}</nav>
        <div className="owner-account"><span>{user.name.slice(0, 1)}</span><div className="owner-account-meta"><strong>{user.name}</strong><small>{roleLabel}</small></div><div className="owner-account-actions">{user.role === 'PLATFORM_ADMIN' && <a href="/platform">플랫폼</a>}<a href="/owner/companies">회사</a><a href="/owner/operations">운영</a><a href="/change-password">비밀번호</a><button aria-label="로그아웃" onClick={logout} type="button">나가기</button></div></div>
      </aside>
      <div className="owner-workspace">
        <header className="owner-mobile-header"><OwnerBrand /><div aria-label="관리 및 계정" className="owner-mobile-actions" role="group">{user.role === 'PLATFORM_ADMIN' && <a href="/platform">플랫폼</a>}<a href="/owner/operations">운영</a><a href="/change-password">비밀번호</a><button className="owner-mobile-logout" onClick={logout} type="button">로그아웃</button></div></header>
        <nav className="owner-mobile-nav" aria-label="관리자 메뉴">{nav.map(([label, href]) => { const active = isActivePath(pathname, href); return <a aria-current={active ? 'page' : undefined} className={active ? 'active' : ''} href={href} key={href}>{label}</a>; })}</nav>
        {children}
      </div>
    </div>
  );
}
