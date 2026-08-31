'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- Sites runtime에서 탭 이동은 전체 문서 탐색으로 유지한다. */

import { useCallback, useEffect, useRef, useState } from 'react';

type Employee = {
  id: number; name: string; loginId: string; companyName: string; isActive: boolean;
  mustChangePassword: boolean; createdAt: string; updatedAt: string; deletedAt: string | null;
};
type Pagination = { page: number; pageSize: number; total: number; pageCount: number };
type WorkRow = {
  statusDate: string; firstClockIn: string | null; lastClockOut: string | null; outsideCount: number;
  statusLabel: string; recordHealthLabel: string; corrected: boolean;
  timeline: { id: number; time: string; label: string; actorName: string; source: string; note: string;
    companyName: string; effective: boolean }[];
};
type LeaveRow = {
  id: number; leaveDate: string; leaveTypeLabel: string; memo: string; actorName: string;
  cancelledAt: string | null; cancellationReason: string | null;
};
type CorrectionRow = {
  id: number; statusDate: string; item: string; before: string; after: string;
  actorName: string; reason: string; createdTime: string;
};
type DetailTab = 'basic' | 'work' | 'leave' | 'correction';

function currentMonth() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' })
    .format(new Date()).slice(0, 7);
}

export function EmployeeDetail({ employeeId, tab }: { employeeId: number; tab: DetailTab }) {
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [month, setMonth] = useState(currentMonth());
  const [work, setWork] = useState<WorkRow[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRow[]>([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 30, total: 0, pageCount: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError('');
    try {
      const detailRequest = fetch(`/api/owner/employees/${employeeId}`, { cache: 'no-store' });
      let tabRequest: Promise<Response> | null = null;
      if (tab === 'work') tabRequest = fetch(`/api/owner/work-records?view=monthly&month=${month}&employeeId=${employeeId}&page=${page}&pageSize=50`, { cache: 'no-store' });
      if (tab === 'leave') tabRequest = fetch(`/api/owner/leaves?state=ALL&month=${month}&employeeId=${employeeId}&page=${page}&pageSize=50`, { cache: 'no-store' });
      if (tab === 'correction') tabRequest = fetch(`/api/owner/work-records?view=corrections&employeeId=${employeeId}&page=${page}&pageSize=50`, { cache: 'no-store' });
      const [detailResponse, tabResponse] = await Promise.all([detailRequest, tabRequest]);
      if (detailResponse.status === 401) { window.location.assign('/'); return; }
      const detail = await detailResponse.json().catch(() => ({})) as { employee?: Employee; error?: string };
      if (!detailResponse.ok || !detail.employee) throw new Error(detail.error ?? '직원 정보를 불러오지 못했습니다.');
      if (version !== requestVersion.current) return;
      setEmployee(detail.employee);
      if (tabResponse) {
        const data = await tabResponse.json().catch(() => ({})) as { items?: unknown[]; pagination?: Pagination; error?: string };
        if (!tabResponse.ok || !data.items) throw new Error(data.error ?? '상세 기록을 불러오지 못했습니다.');
        if (version !== requestVersion.current) return;
        setPagination(data.pagination ?? { page: 1, pageSize: 50, total: data.items.length, pageCount: 1 });
        if (tab === 'work') setWork(data.items as WorkRow[]);
        if (tab === 'leave') setLeaves(data.items as LeaveRow[]);
        if (tab === 'correction') setCorrections(data.items as CorrectionRow[]);
      }
    } catch (requestError) {
      if (version === requestVersion.current) {
        setError(requestError instanceof Error ? requestError.message : '직원 정보를 불러오지 못했습니다.');
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [employeeId, month, page, tab]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [load]);

  return (
    <main className="owner-page employee-detail-page">
      <a className="back-navigation" href="/owner/employees">← 직원관리로 돌아가기</a>
      <header className="employee-detail-header">
        <div><span>EMPLOYEE DETAIL</span><h1>{employee?.name ?? '직원 상세'}</h1><p>{employee?.companyName ?? '직원 정보를 불러오는 중입니다.'}</p></div>
        {employee && <div className="employee-state-summary"><span className={employee.isActive ? 'active' : 'inactive'}>{employee.isActive ? '사용 중' : '비활성'}</span><small>{employee.deletedAt ? '삭제 처리된 계정' : employee.mustChangePassword ? '비밀번호 변경 필요' : '계정 정상'}</small></div>}
      </header>
      <nav aria-label="직원 상세 메뉴" className="record-tabs employee-detail-tabs">
        <a aria-current={tab === 'basic' ? 'page' : undefined} className={tab === 'basic' ? 'active' : ''} href={`/owner/employees/${employeeId}?tab=basic`}>기본정보</a>
        <a aria-current={tab === 'work' ? 'page' : undefined} className={tab === 'work' ? 'active' : ''} href={`/owner/employees/${employeeId}?tab=work`}>근무기록</a>
        <a aria-current={tab === 'leave' ? 'page' : undefined} className={tab === 'leave' ? 'active' : ''} href={`/owner/employees/${employeeId}?tab=leave`}>휴가</a>
        <a aria-current={tab === 'correction' ? 'page' : undefined} className={tab === 'correction' ? 'active' : ''} href={`/owner/employees/${employeeId}?tab=correction`}>수정이력</a>
      </nav>
      {error && <div className="load-error" role="alert"><span>{error}</span><button onClick={() => void load()} type="button">다시 시도</button></div>}
      {loading && !employee && <div className="empty-state" role="status">직원 정보를 불러오는 중입니다…</div>}
      {employee && tab === 'basic' && <section className="employee-basic-panel"><dl><div><dt>이름</dt><dd>{employee.name}</dd></div><div><dt>소속 회사</dt><dd>{employee.companyName}</dd></div><div><dt>로그인 아이디</dt><dd>{employee.loginId}</dd></div><div><dt>계정 상태</dt><dd>{employee.isActive ? '사용 중' : '비활성'}</dd></div><div><dt>비밀번호 상태</dt><dd>{employee.mustChangePassword ? '다음 로그인 시 변경 필요' : '정상'}</dd></div><div><dt>등록일</dt><dd>{new Date(employee.createdAt).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}</dd></div></dl><a className="wide-primary employee-edit-action" href={`/owner/employees?employee=${employee.id}`}>기본정보 수정</a></section>}
        {employee && tab !== 'basic' && <section className="employee-record-panel"><div className="employee-record-toolbar"><div><h2>{tab === 'work' ? '근무기록' : tab === 'leave' ? '휴가 현황' : '수정 이력'}</h2><span>{pagination.total}건</span></div>{tab !== 'correction' && <label>조회 월<input type="month" value={month} onChange={(event) => { setMonth(event.target.value); setPage(1); }} /></label>}</div>
        {!loading && tab === 'work' && work.length === 0 && <div className="empty-state"><strong>이 달의 근무기록이 없습니다.</strong><span>이벤트 또는 휴가가 등록되면 표시됩니다.</span></div>}
        {tab === 'work' && work.map((row) => <article className="employee-day-card" key={row.statusDate}><header><div><time>{row.statusDate}</time><strong>{row.statusLabel}</strong></div><span>{row.recordHealthLabel}</span></header><dl><div><dt>최초 출근</dt><dd>{row.firstClockIn ?? '—'}</dd></div><div><dt>최종 퇴근</dt><dd>{row.lastClockOut ?? '—'}</dd></div><div><dt>외근</dt><dd>{row.outsideCount}회</dd></div><div><dt>관리자 정정</dt><dd>{row.corrected ? '있음' : '없음'}</dd></div></dl>{row.timeline.length > 0 && <details><summary>이벤트 타임라인</summary><ol>{row.timeline.map((event) => <li className={!event.effective ? 'superseded' : ''} key={event.id}><time>{event.time}</time><strong>{event.label}</strong><span>{event.companyName} · {event.actorName} · {event.source === 'ADMIN' ? '관리자' : event.source === 'MIGRATION' ? '기존 이관' : '직원'}{!event.effective ? ' · 정정 전 원본' : ''}</span></li>)}</ol></details>}</article>)}
        {!loading && tab === 'leave' && leaves.length === 0 && <div className="empty-state"><strong>이 달의 휴가가 없습니다.</strong><span>등록된 휴가와 취소 기록이 함께 표시됩니다.</span></div>}
        {tab === 'leave' && leaves.map((leave) => <article className={`employee-leave-card ${leave.cancelledAt ? 'cancelled' : ''}`} key={leave.id}><div><time>{leave.leaveDate}</time><strong>{leave.leaveTypeLabel}</strong><span>{leave.cancelledAt ? '취소됨' : '등록됨'}</span></div><p>{leave.memo || '메모 없음'}</p><small>{leave.cancelledAt ? `취소 사유: ${leave.cancellationReason}` : `등록자: ${leave.actorName}`}</small></article>)}
        {!loading && tab === 'correction' && corrections.length === 0 && <div className="empty-state"><strong>정정 이력이 없습니다.</strong><span>관리자가 근무기록을 정정하면 표시됩니다.</span></div>}
        {tab === 'correction' && corrections.map((row) => <article className="employee-correction-card" key={row.id}><header><time>{row.statusDate} · {row.createdTime}</time><strong>{row.item}</strong></header><dl><div><dt>변경 전</dt><dd>{row.before}</dd></div><div><dt>변경 후</dt><dd>{row.after}</dd></div></dl><p>{row.reason}</p><small>수정자 {row.actorName}</small></article>)}
        {pagination.pageCount > 1 && <nav aria-label="상세 기록 페이지 이동" className="pagination"><button disabled={pagination.page <= 1} onClick={() => setPage(pagination.page - 1)} type="button">이전</button><span>{pagination.page} / {pagination.pageCount}</span><button disabled={pagination.page >= pagination.pageCount} onClick={() => setPage(pagination.page + 1)} type="button">다음</button></nav>}
      </section>}
    </main>
  );
}
