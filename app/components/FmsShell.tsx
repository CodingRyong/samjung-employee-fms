'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

const companyMenu = [
  { id: 'all', label: '통합 보기', short: 'ALL' },
  { id: '1', label: '삼정건설이엔지', short: '건설' },
  { id: '2', label: '삼정이엔씨건축사사무소', short: '건축' },
  { id: '3', label: '삼정이엔엠', short: 'ENM' },
];

const mainMenu = [
  { href: '/', label: '홈', icon: '⌂' },
  { href: '/tasks', label: '업무', icon: '▣' },
  { href: '/sites', label: '현장', icon: '⌖' },
  { href: '/schedule', label: '일정', icon: '□' },
  { href: '/employees', label: '직원', icon: '人' },
  { href: '/admin', label: '관리', icon: '⚙', adminOnly: true },
];

const pageTitles: Record<string, { title: string; description: string }> = {
  '/': { title: '오늘 운영 현황', description: '직원·업무·현장·근태를 한눈에 확인합니다.' },
  '/tasks': { title: '업무 관리', description: '업무 배정과 진행률, 마감 상태를 관리합니다.' },
  '/sites': { title: '현장 관리', description: '현장 일정과 담당자, 작업 진행을 관리합니다.' },
  '/schedule': { title: '통합 일정', description: '직원·업무·현장 일정을 함께 확인합니다.' },
  '/employees': { title: '직원 관리', description: '법인별 직원 상태와 배정 가능 여부를 확인합니다.' },
  '/admin': { title: '운영 관리', description: '권한, 휴가 승인, 시스템 기준을 관리합니다.' },
};

type Viewer = { name: string; email: string; accessRole: 'EMPLOYEE' | 'MANAGER' | 'ADMIN'; initials: string };

export function FmsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const selectedCompany = params.get('company') ?? 'all';
  const [mobileOpen, setMobileOpen] = useState(false);
  const [viewer, setViewer] = useState<Viewer>({ name: '관리자', email: 'preview@samjung.co.kr', accessRole: 'ADMIN', initials: '관리' });
  const [authenticated, setAuthenticated] = useState(false);
  const page = pageTitles[pathname] ?? pageTitles['/'];

  useEffect(() => {
    fetch('/api/dashboard').then(async (response) => {
      if (!response.ok) return;
      const data = await response.json() as { currentUser: { email: string }; currentEmployee: { name: string; accessRole: Viewer['accessRole']; initials: string } };
      setAuthenticated(true);
      setViewer({ name: data.currentEmployee.name, email: data.currentUser.email, accessRole: data.currentEmployee.accessRole, initials: data.currentEmployee.initials });
    }).catch(() => undefined);
  }, []);

  const companyName = companyMenu.find((company) => company.id === selectedCompany)?.label ?? '통합 보기';
  const companyHref = (id: string) => `${pathname}${id === 'all' ? '' : `?company=${id}`}`;
  const menuHref = (href: string) => `${href}${selectedCompany === 'all' ? '' : `?company=${selectedCompany}`}`;

  return (
    <div className="fms-shell">
      {mobileOpen && <button className="shell-scrim" aria-label="메뉴 닫기" onClick={() => setMobileOpen(false)} type="button" />}
      <aside className={`fms-sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="fms-brand"><span className="fms-brand-mark">S</span><span><b>SAMJUNG</b><small>OPERATIONS FMS</small></span></div>

        <p className="shell-label">법인별 운영</p>
        <div className="company-switcher">
          {companyMenu.map((company) => <Link className={selectedCompany === company.id ? 'company-link active' : 'company-link'} href={companyHref(company.id)} key={company.id} onClick={() => setMobileOpen(false)}><span>{company.short}</span><b>{company.label}</b><i>›</i></Link>)}
        </div>

        <p className="shell-label menu-label">메인 메뉴</p>
        <nav className="main-navigation" aria-label="메인 메뉴">
          {mainMenu.filter((item) => !item.adminOnly || viewer.accessRole === 'ADMIN').map((item) => {
            const active = pathname === item.href;
            return <Link className={active ? 'shell-nav-item active' : 'shell-nav-item'} href={menuHref(item.href)} key={item.href} onClick={() => setMobileOpen(false)}><span>{item.icon}</span>{item.label}{item.label === '업무' && <em>6</em>}</Link>;
          })}
        </nav>

        <div className="role-guide"><span>{viewer.accessRole}</span><p>{viewer.accessRole === 'ADMIN' ? '전체 법인 운영 권한' : viewer.accessRole === 'MANAGER' ? '팀 조회·업무 배정 권한' : '본인 업무·근태 사용 권한'}</p></div>
        <div className="shell-user"><span className="shell-avatar">{viewer.initials}</span><span><b>{viewer.name}</b><small>{viewer.email}</small></span>{authenticated ? <Link aria-label="로그아웃" href="/signout-with-chatgpt?return_to=%2F">↗</Link> : <Link aria-label="로그인" href="/signin-with-chatgpt?return_to=%2F">→</Link>}</div>
      </aside>

      <div className="fms-workspace">
        <header className="fms-topbar">
          <button className="shell-mobile-menu" aria-label="메뉴 열기" onClick={() => setMobileOpen(true)} type="button">☰</button>
          <div className="topbar-title"><span className="mobile-brand">S</span><div><b>{page.title}</b><small>{companyName}</small></div></div>
          <label className="global-search"><span>⌕</span><input aria-label="통합 검색" placeholder="직원, 업무, 현장 통합 검색" /><kbd>Ctrl K</kbd></label>
          <div className="topbar-actions"><button aria-label="알림" type="button">♢<i /></button>{authenticated ? <span className="top-role">{viewer.accessRole}</span> : <Link className="top-signin" href="/signin-with-chatgpt?return_to=%2F">직원 로그인 · 가입</Link>}<span className="shell-avatar top-avatar">{viewer.initials}</span></div>
        </header>
        <main className="fms-main"><div className="page-heading"><div><h1>{page.title}</h1><p>{page.description}</p></div><span className="current-company">{companyName}</span></div>{children}</main>
      </div>
    </div>
  );
}
