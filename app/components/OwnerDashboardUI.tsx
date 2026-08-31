'use client';

import type { ReactNode } from 'react';
import { STATUS_LABELS, type OwnerStatusCode } from '@/app/lib/fms-domain';

export type DashboardCompany = { id: number; name: string };

type OwnerToolbarProps = {
  companyFilter: ReactNode;
  refreshControls: ReactNode;
};

export function OwnerToolbar({ companyFilter, refreshControls }: OwnerToolbarProps) {
  return (
    <section className="owner-toolbar" aria-label="회사 선택 및 새로고침 상태">
      <div className="owner-toolbar-filter">{companyFilter}</div>
      <div className="owner-toolbar-refresh">{refreshControls}</div>
    </section>
  );
}

type CompanyFilterProps = {
  activeCompanyId: number;
  companies: DashboardCompany[];
  onChange: (companyId: number) => void;
};

export function CompanyFilter({ activeCompanyId, companies, onChange }: CompanyFilterProps) {
  return (
    <div className="company-filter" aria-label="회사 필터" role="group">
      <button aria-pressed={activeCompanyId === 0} className={activeCompanyId === 0 ? 'is-active' : ''} onClick={() => onChange(0)} type="button">전체</button>
      {companies.map((company) => (
        <button
          aria-pressed={activeCompanyId === company.id}
          className={activeCompanyId === company.id ? 'is-active' : ''}
          key={company.id}
          onClick={() => onChange(company.id)}
          title={company.name}
          type="button"
        >
          {company.name}
        </button>
      ))}
    </div>
  );
}

type KpiCardProps = {
  active: boolean;
  label: string;
  onClick: () => void;
  percentage?: number;
  status: OwnerStatusCode | 'ALL';
  value: number;
};

function statusClass(status: OwnerStatusCode | 'ALL') {
  return status.toLowerCase().replaceAll('_', '-');
}

export function KpiCard({ active, label, onClick, percentage, status, value }: KpiCardProps) {
  return (
    <button
      aria-label={`${label} ${value}명${percentage === undefined ? '' : `, ${percentage}%`}`}
      aria-pressed={active}
      className={`kpi-card kpi-${statusClass(status)}${active ? ' is-active' : ''}`}
      onClick={onClick}
      type="button"
    >
      <span className="kpi-label"><i aria-hidden="true" />{label}</span>
      <strong>{value}<small>명</small></strong>
      {percentage !== undefined && <span className="kpi-percentage">{percentage}%</span>}
    </button>
  );
}

type SectionHeaderProps = {
  actions?: ReactNode;
  id?: string;
  level?: 1 | 2;
  meta?: string;
  title: string;
};

export function SectionHeader({ actions, id, level = 2, meta, title }: SectionHeaderProps) {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <header className="dashboard-section-header">
      <div><Heading id={id}>{title}</Heading>{meta && <span>{meta}</span>}</div>
      {actions && <div className="dashboard-section-actions">{actions}</div>}
    </header>
  );
}

type SearchFieldProps = {
  id: string;
  label: string;
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
};

export function SearchField({ id, label, onChange, placeholder, value }: SearchFieldProps) {
  return (
    <div className="search-field">
      <label className="visually-hidden" htmlFor={id}>{label}</label>
      <svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m12.5 12.5 4 4" /></svg>
      <input autoComplete="off" id={id} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} type="search" value={value} />
      {value && <button aria-label="검색어 지우기" onClick={() => onChange('')} type="button">×</button>}
    </div>
  );
}

export function StatusBadge({ status }: { status: OwnerStatusCode }) {
  return <em className={`status-badge badge-${statusClass(status)}`}>{STATUS_LABELS[status]}</em>;
}

type TableShellProps = {
  busy: boolean;
  children: ReactNode;
  className?: string;
  loaded: boolean;
};

export function TableShell({ busy, children, className = '', loaded }: TableShellProps) {
  return (
    <div aria-busy={busy} className={`table-shell ${className} data-table-motion${loaded ? ' is-loaded' : ''}`.trim()}>
      {children}
    </div>
  );
}
