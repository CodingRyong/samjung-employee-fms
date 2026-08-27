'use client';

import { useCallback, useEffect, useState } from 'react';

type Company = { id: number; code: string; name: string };
type Employee = { id: number; name: string; loginId: string; companyId: number; companyName: string; isActive: boolean };
type FormState = { id?: number; name: string; loginId: string; password: string; companyId: number; isActive: boolean };
const emptyForm: FormState = { name: '', loginId: '', password: '', companyId: 1, isActive: true };

export function EmployeeManagement() {
  const [employees, setEmployees] = useState<Employee[]>([]); const [companies, setCompanies] = useState<Company[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm); const [open, setOpen] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const [search, setSearch] = useState(''); const [companyFilter, setCompanyFilter] = useState(1); const [deleteConfirm, setDeleteConfirm] = useState(false);
  const load = useCallback(async () => { const response = await fetch('/api/owner/employees', { cache: 'no-store' }); if (response.status === 401) return window.location.assign('/'); if (!response.ok) return; const data = await response.json() as { employees: Employee[]; companies: Company[] }; setEmployees(data.employees); setCompanies(data.companies); }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const id = Number(new URLSearchParams(window.location.search).get('employee')); const employee = employees.find((item) => item.id === id); if (employee) edit(employee); }, [employees]);

  function edit(employee: Employee) { setCompanyFilter(employee.companyId); setForm({ id: employee.id, name: employee.name, loginId: employee.loginId, password: '', companyId: employee.companyId, isActive: employee.isActive }); setError(''); setOpen(true); }
  function add() { setForm({ ...emptyForm, companyId: companyFilter }); setError(''); setOpen(true); }
  async function save() {
    setSaving(true); setError(''); const response = await fetch('/api/owner/employees', { method: form.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) }); const data = await response.json() as { error?: string };
    if (!response.ok) { setError(data.error ?? '직원 정보를 저장하지 못했습니다.'); setSaving(false); return; }
    await load(); setCompanyFilter(form.companyId); setOpen(false); setSaving(false); window.history.replaceState({}, '', '/owner/employees');
  }
  async function deleteEmployee() {
    if (!form.id) return;
    setSaving(true); setError('');
    const response = await fetch('/api/owner/employees', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: form.id }) });
    const data = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) { setError(data.error ?? '직원을 삭제하지 못했습니다.'); setSaving(false); return; }
    await load(); setDeleteConfirm(false); setOpen(false); setSaving(false); window.history.replaceState({}, '', '/owner/employees');
  }
  const companyEmployees = employees.filter((employee) => employee.companyId === companyFilter);
  const filtered = companyEmployees.filter((employee) => employee.name.includes(search.trim()) || employee.loginId.includes(search.trim().toLowerCase()));
  const selectedCompany = companies.find((company) => company.id === companyFilter);

  return (
    <main className="owner-page">
      <header className="owner-page-head compact"><div><span>직원관리</span><h1>직원 계정을 간단하게 관리하세요</h1><p>업무에 필요한 최소 정보만 저장합니다.</p></div><button className="header-primary" onClick={add} type="button">직원 추가</button></header>
      <section className="management-company-tabs" aria-label="회사별 직원 분류">
        {companies.map((company) => <button className={companyFilter === company.id ? 'active' : ''} key={company.id} onClick={() => { setCompanyFilter(company.id); setSearch(''); }} type="button"><span>{company.name}</span><strong>{employees.filter((employee) => employee.companyId === company.id).length}<small>명</small></strong></button>)}
      </section>
      <section className="employee-list-section management-section">
        <div className="list-toolbar"><div><h2>{selectedCompany?.name ?? '등록 직원'}</h2><span>사용 {companyEmployees.filter((item) => item.isActive).length}명 · 비활성 {companyEmployees.filter((item) => !item.isActive).length}명</span></div><label className="employee-search"><span>⌕</span><input aria-label="직원 이름 또는 아이디 검색" placeholder="직원 이름 또는 아이디" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        <div className="management-table"><div className="management-head"><span>직원</span><span>로그인 아이디</span><span>소속 회사</span><span>사용 여부</span><span /></div>{filtered.map((employee) => <button className={!employee.isActive ? 'inactive' : ''} key={employee.id} onClick={() => edit(employee)} type="button"><span className="employee-name"><i>{employee.name.slice(0, 1)}</i><b>{employee.name}</b></span><span>{employee.loginId}</span><span>{employee.companyName}</span><span><em className={employee.isActive ? 'active-state' : 'inactive-state'}>{employee.isActive ? '사용' : '비활성'}</em></span><span className="row-edit">수정</span></button>)}</div>
      </section>
      {open && <div className="modal-backdrop" role="presentation"><section aria-labelledby="employee-form-title" aria-modal="true" className="simple-modal employee-form-modal" role="dialog"><button aria-label="닫기" className="modal-close" onClick={() => setOpen(false)} type="button">×</button><span className="modal-eyebrow">{form.id ? '직원정보 수정' : '신규 직원'}</span><h2 id="employee-form-title">{form.id ? `${form.name} 정보` : '직원 추가'}</h2><div className="employee-form-grid"><label>이름<input autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label><label>로그인 아이디<input autoCapitalize="none" value={form.loginId} onChange={(event) => setForm({ ...form, loginId: event.target.value })} /></label><label className="full">{form.id ? '새 비밀번호 (변경 시에만)' : '초기 비밀번호'}<input type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label><label className="full">소속 회사<select value={form.companyId} onChange={(event) => setForm({ ...form, companyId: Number(event.target.value) })}>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label><label className="active-toggle full"><input checked={form.isActive} type="checkbox" onChange={(event) => setForm({ ...form, isActive: event.target.checked })} /><span><strong>계정 사용</strong><small>끄면 해당 직원은 로그인할 수 없습니다.</small></span></label></div>{error && <p className="form-error">{error}</p>}<div className="modal-actions"><button onClick={() => setOpen(false)} type="button">취소</button><button className="primary" disabled={saving} onClick={save} type="button">{form.id ? '수정 저장' : '직원 추가'}</button></div>{form.id && <button className="employee-delete-button" onClick={() => { setError(''); setDeleteConfirm(true); }} type="button">직원 삭제</button>}</section></div>}
      {deleteConfirm && <div className="modal-backdrop destructive-backdrop" role="presentation"><section aria-labelledby="delete-employee-title" aria-modal="true" className="simple-modal confirm-modal" role="alertdialog"><span className="confirm-icon delete">삭</span><h2 id="delete-employee-title">{form.name} 직원을 삭제할까요?</h2><p>직원목록에서 제거되고 더 이상 로그인할 수 없습니다. 기존 상태기록은 보존됩니다.</p>{error && <p className="form-error">{error}</p>}<div className="modal-actions"><button onClick={() => setDeleteConfirm(false)} type="button">취소</button><button className="primary danger" disabled={saving} onClick={deleteEmployee} type="button">삭제 확인</button></div></section></div>}
    </main>
  );
}
