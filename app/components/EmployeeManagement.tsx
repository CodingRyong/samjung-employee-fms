'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PASSWORD_REQUIREMENTS, validateNewPassword,
} from '@/app/lib/password-policy';
import { useAccessibleDialog } from '@/app/lib/useAccessibleDialog';
import { useDialogPresence } from '@/app/lib/useDialogPresence';

type Company = { id: number; code: string; name: string; status: 'ACTIVE' | 'INACTIVE' };
type Employee = {
  id: number; name: string; loginId: string; companyId: number; companyName: string;
  isActive: boolean; mustChangePassword: boolean;
};
type FormState = { id?: number; name: string; loginId: string; password: string; companyId: number; isActive: boolean };
type Pagination = { page: number; pageSize: number; total: number; pageCount: number };
type CompanyCount = { companyId: number; total: number; active: number; inactive: number };
type EmployeeData = {
  employees: Employee[]; companies: Company[]; companyCounts: CompanyCount[]; pagination: Pagination;
};

const emptyForm: FormState = { name: '', loginId: '', password: '', companyId: 0, isActive: true };
const loginIdPattern = /^[a-z0-9._-]{3,40}$/;

export function EmployeeManagement() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState(0);
  const [companyCounts, setCompanyCounts] = useState<CompanyCount[]>([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 30, total: 0, pageCount: 1 });
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [reason, setReason] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [requestKey, setRequestKey] = useState('');
  const [deleteRequestKey, setDeleteRequestKey] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const handledEmployeeParam = useRef(false);
  const requestVersion = useRef(0);
  const dialogMode: 'form' | 'delete' | null = !open ? null : deleteConfirm ? 'delete' : 'form';
  const dialogPresence = useDialogPresence(dialogMode);
  const [dialogRef, onDialogKeyDown] = useAccessibleDialog(dialogPresence.mounted, () => {
    if (saving) return;
    if (deleteConfirm) setDeleteConfirm(false);
    else setOpen(false);
  }, dialogPresence.value);

  const requestEmployees = useCallback(async (filters: {
    companyId: number; search: string; page: number;
  }): Promise<EmployeeData | null> => {
    const params = new URLSearchParams({ page: String(filters.page), pageSize: '30' });
    if (filters.companyId) params.set('company', String(filters.companyId));
    if (filters.search) params.set('search', filters.search);
    const response = await fetch(`/api/owner/employees?${params}`, { cache: 'no-store' });
    if (response.status === 401) {
      window.location.assign('/');
      return null;
    }
    const data = await response.json().catch(() => ({})) as Partial<EmployeeData> & { error?: string };
    if (!response.ok || !data.employees || !data.companies || !data.companyCounts || !data.pagination) {
      throw new Error(data.error ?? '직원 정보를 불러오지 못했습니다.');
    }
    return data as EmployeeData;
  }, []);

  const applyEmployees = useCallback((data: EmployeeData) => {
    const fallbackCompanyId = data.companies.find((company) => company.status === 'ACTIVE')?.id
      ?? data.companies[0]?.id ?? 0;
    setEmployees(data.employees);
    setCompanies(data.companies);
    setCompanyCounts(data.companyCounts);
    setPagination(data.pagination);
    setPage(data.pagination.page);
    setCompanyFilter((current) => current || fallbackCompanyId);
    setForm((current) => current.id || current.companyId || !fallbackCompanyId
      ? current
      : { ...current, companyId: fallbackCompanyId });
    setLoadError('');
    setHasLoaded(true);
  }, []);

  const load = useCallback(async (filters = {
    companyId: companyFilter, search: debouncedSearch, page,
  }) => {
    const version = ++requestVersion.current;
    await Promise.resolve();
    if (version === requestVersion.current) setLoading(true);
    try {
      const data = await requestEmployees(filters);
      if (version === requestVersion.current && data) applyEmployees(data);
    } catch (requestError) {
      if (version === requestVersion.current) {
        setLoadError(requestError instanceof Error ? requestError.message : '직원 정보를 불러오지 못했습니다.');
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [applyEmployees, companyFilter, debouncedSearch, page, requestEmployees]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (handledEmployeeParam.current) return;
    handledEmployeeParam.current = true;
    const id = Number(new URLSearchParams(window.location.search).get('employee'));
    if (!Number.isInteger(id) || id < 1) return;
    void fetch(`/api/owner/employees/${id}`, { cache: 'no-store' })
      .then(async (response) => {
        if (response.status === 401) { window.location.assign('/'); return null; }
        const data = await response.json().catch(() => ({})) as { employee?: Employee & { deletedAt?: string | null }; error?: string };
        if (!response.ok || !data.employee || data.employee.deletedAt) throw new Error(data.error ?? '직원 정보를 불러오지 못했습니다.');
        return data.employee;
      })
      .then((employee) => {
        if (!employee) return;
        setCompanyFilter(employee.companyId);
        setPage(1);
        setForm({ id: employee.id, name: employee.name, loginId: employee.loginId, password: '', companyId: employee.companyId, isActive: employee.isActive });
        setReason('');
        setRequestKey(crypto.randomUUID());
        setOpen(true);
      })
      .catch((requestError: unknown) => setLoadError(requestError instanceof Error ? requestError.message : '직원 정보를 불러오지 못했습니다.'));
  }, []);

  const normalizedLoginId = form.loginId.trim().toLowerCase();
  const passwordIssue = !form.id || form.password
    ? validateNewPassword(form.password, normalizedLoginId)
    : null;
  const saveIssue = !form.name.trim()
    ? '이름을 입력해 주세요.'
    : !loginIdPattern.test(normalizedLoginId)
      ? '로그인 아이디는 영문, 숫자, 점, 밑줄, 하이픈을 사용해 3~40자로 입력해 주세요.'
      : !form.companyId
        ? '소속 회사를 선택해 주세요.'
        : passwordIssue
          ? passwordIssue
          : form.id && reason.trim().length < 2
            ? '수정 사유를 2자 이상 입력해 주세요.'
            : '';

  function edit(employee: Employee) {
    setCompanyFilter(employee.companyId);
    setForm({ id: employee.id, name: employee.name, loginId: employee.loginId, password: '', companyId: employee.companyId, isActive: employee.isActive });
    setShowPassword(false);
    setReason('');
    setRequestKey(crypto.randomUUID());
    setError('');
    setOpen(true);
  }

  function add() {
    const companyId = companies.find((company) => company.id === companyFilter && company.status === 'ACTIVE')?.id
      ?? companies.find((company) => company.status === 'ACTIVE')?.id ?? 0;
    setForm({ ...emptyForm, companyId });
    setShowPassword(false);
    setReason('');
    setRequestKey(crypto.randomUUID());
    setError('');
    setOpen(true);
  }

  async function save() {
    if (saveIssue) {
      setError(saveIssue);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/owner/employees', {
        method: form.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, reason: form.id ? reason : undefined, requestKey }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '직원 정보를 저장하지 못했습니다.');
      await load({ companyId: form.companyId, search: '', page: 1 });
      setCompanyFilter(form.companyId);
      setSearch('');
      setDebouncedSearch('');
      setPage(1);
      setOpen(false);
      window.history.replaceState({}, '', '/owner/employees');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '직원 정보를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteEmployee() {
    if (!form.id) return;
    if (deleteReason.trim().length < 2) {
      setError('삭제 사유를 2자 이상 입력해 주세요.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/owner/employees', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: form.id, reason: deleteReason, requestKey: deleteRequestKey }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? '직원을 삭제하지 못했습니다.');
      await load({ companyId: companyFilter, search: debouncedSearch, page: 1 });
      setPage(1);
      setDeleteConfirm(false);
      setOpen(false);
      window.history.replaceState({}, '', '/owner/employees');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '직원을 삭제하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  const selectedCompany = companies.find((company) => company.id === companyFilter);
  const selectedCounts = companyCounts.find((count) => count.companyId === companyFilter);

  return (
    <main className="owner-page">
      <header className="owner-page-head compact"><div><span>직원관리</span><h1>직원 계정을 간단하게 관리하세요</h1><p>업무에 필요한 최소 정보만 저장합니다.</p></div><button className="header-primary" disabled={!hasLoaded || !companies.some((company) => company.status === 'ACTIVE')} onClick={add} type="button">직원 추가</button></header>
      {loadError && <div className="load-error" role="alert"><span>{loadError}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      <section className="management-company-tabs" aria-label="회사별 직원 분류">{companies.map((company) => <button aria-pressed={companyFilter === company.id} className={companyFilter === company.id ? 'active' : ''} key={company.id} onClick={() => { setCompanyFilter(company.id); setSearch(''); setDebouncedSearch(''); setPage(1); }} type="button"><span>{company.name}{company.status === 'INACTIVE' ? ' · 비활성' : ''}</span><strong>{companyCounts.find((count) => count.companyId === company.id)?.total ?? 0}<small>명</small></strong></button>)}</section>
      <section className="employee-list-section management-section">
        <div className="list-toolbar"><div><h2>{selectedCompany?.name ?? '등록 직원'}</h2><span>사용 {selectedCounts?.active ?? 0}명 · 비활성 {selectedCounts?.inactive ?? 0}명</span></div><label className="employee-search"><span aria-hidden="true">⌕</span><input aria-label="직원 이름 또는 아이디 검색" placeholder="직원 이름 또는 아이디" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        <div aria-busy={loading} className={`management-table data-table-motion ${hasLoaded ? 'is-loaded' : ''}`}><div className="management-head"><span>직원</span><span>로그인 아이디</span><span>소속 회사</span><span>사용 여부</span><span>관리</span></div>{!hasLoaded && !loadError && <div className="empty-list" role="status">직원 정보를 불러오는 중입니다…</div>}{hasLoaded && employees.length === 0 && <div className="empty-list">{debouncedSearch ? '검색 결과가 없습니다.' : '등록된 직원이 없습니다.'}</div>}{employees.map((employee) => <div className={`management-row ${!employee.isActive ? 'inactive' : ''}`} key={employee.id}><a aria-label={`${employee.name} 직원 상세 보기`} className="employee-name" href={`/owner/employees/${employee.id}`}><i>{employee.name.slice(0, 1)}</i><b>{employee.name}</b></a><span>{employee.loginId}{employee.mustChangePassword && <em className="password-change-badge">변경 필요</em>}</span><span>{employee.companyName}</span><span><em className={employee.isActive ? 'active-state' : 'inactive-state'}>{employee.isActive ? '사용' : '비활성'}</em></span><button className="row-edit" onClick={() => edit(employee)} type="button">수정하기</button></div>)}</div>
        {pagination.pageCount > 1 && <nav aria-label="직원 목록 페이지 이동" className="pagination"><button disabled={loading || pagination.page <= 1} onClick={() => setPage(pagination.page - 1)} type="button">이전</button><span>{pagination.page} / {pagination.pageCount} · 총 {pagination.total}명</span><button disabled={loading || pagination.page >= pagination.pageCount} onClick={() => setPage(pagination.page + 1)} type="button">다음</button></nav>}
      </section>

      {dialogPresence.value && <div className={`modal-backdrop ${dialogPresence.value === 'delete' ? 'destructive-backdrop' : ''}`} data-state={dialogPresence.state} onMouseDown={(event) => {
        if (saving || event.target !== event.currentTarget) return;
        if (dialogPresence.value === 'delete') setDeleteConfirm(false);
        else setOpen(false);
      }} role="presentation">{dialogPresence.value === 'form'
? <section aria-labelledby="employee-form-title" aria-modal="true" className="simple-modal employee-form-modal" key="form" onKeyDown={onDialogKeyDown} ref={dialogRef} role="dialog" tabIndex={-1}><button aria-label="닫기" className="modal-close" disabled={saving} onClick={() => setOpen(false)} type="button">×</button><span className="modal-eyebrow">{form.id ? '직원정보 수정' : '신규 직원'}</span><h2 id="employee-form-title">{form.id ? `${form.name} 정보` : '직원 추가'}</h2><div className="employee-form-grid"><label>이름<input maxLength={30} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label><label>로그인 아이디<input autoCapitalize="none" maxLength={40} value={form.loginId} onChange={(event) => setForm({ ...form, loginId: event.target.value })} /></label><label className="full">{form.id ? '새 비밀번호 (변경 시에만)' : '초기 비밀번호'}<span className="password-input-wrap"><input aria-describedby="employee-password-help employee-form-guidance" maxLength={PASSWORD_MAX_LENGTH} minLength={form.id ? undefined : PASSWORD_MIN_LENGTH} type={showPassword ? 'text' : 'password'} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><button aria-label={`비밀번호 ${showPassword ? '숨기기' : '보기'}`} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)} type="button">{showPassword ? '숨기기' : '보기'}</button></span><small className="password-help" id="employee-password-help">{PASSWORD_REQUIREMENTS} 저장하면 기존 로그인은 해제되고 직원이 다음 로그인에서 다시 변경합니다.</small></label><label className="full">소속 회사<select value={form.companyId} onChange={(event) => setForm({ ...form, companyId: Number(event.target.value) })}>{!form.companyId && <option value={0}>회사 선택</option>}{companies.map((company) => <option disabled={company.status === 'INACTIVE' && company.id !== form.companyId} key={company.id} value={company.id}>{company.name}{company.status === 'INACTIVE' ? ' (비활성)' : ''}</option>)}</select></label><label className="active-toggle full"><input checked={form.isActive} type="checkbox" onChange={(event) => setForm({ ...form, isActive: event.target.checked })} /><span><strong>계정 사용</strong><small>끄면 해당 직원의 기존 로그인도 즉시 해제됩니다.</small></span></label>{form.id && <label className="full correction-reason">수정 사유 <span>필수</span><textarea maxLength={300} placeholder="예: 소속 회사 변경 요청 반영" value={reason} onChange={(event) => setReason(event.target.value)} /></label>}</div>{error && <p className="form-error" role="alert">{error}</p>}{saveIssue && !saving && <p className="form-validation-message" id="employee-form-guidance" role="status">{saveIssue}</p>}<div className="modal-actions"><button disabled={saving} onClick={() => setOpen(false)} type="button">취소</button><button aria-busy={saving} aria-describedby={saveIssue ? 'employee-form-guidance' : undefined} className={`primary${saving ? ' is-pending' : ''}`} disabled={saving || Boolean(saveIssue)} onClick={() => void save()} type="button">{saving ? '저장 중…' : form.id ? '수정 저장' : '직원 추가'}</button></div>{form.id && <button className="employee-delete-button" disabled={saving} onClick={() => { setError(''); setDeleteReason(''); setDeleteRequestKey(crypto.randomUUID()); setDeleteConfirm(true); }} type="button">직원 삭제</button>}</section>
        : <section aria-labelledby="delete-employee-title" aria-modal="true" className="simple-modal confirm-modal" key="delete" onKeyDown={onDialogKeyDown} ref={dialogRef} role="alertdialog" tabIndex={-1}><span className="confirm-icon delete">삭</span><h2 id="delete-employee-title">{form.name} 직원을 삭제할까요?</h2><p>직원목록에서 제거되고 더 이상 로그인할 수 없습니다. 기존 상태기록은 보존됩니다.</p><label className="correction-reason">삭제 사유 <span>필수</span><textarea autoFocus maxLength={300} placeholder="예: 퇴사 처리" value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button disabled={saving} onClick={() => setDeleteConfirm(false)} type="button">취소</button><button className="primary danger" disabled={saving || deleteReason.trim().length < 2} onClick={() => void deleteEmployee()} type="button">{saving ? '처리 중…' : '삭제 확인'}</button></div></section>}
      </div>}
    </main>
  );
}
