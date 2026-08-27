'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AppUser, DailyStatusCode } from '@/db/simple-service';

type TodayStatus = {
  code: DailyStatusCode | 'UNREGISTERED'; label: string; siteName: string | null;
  expectedEndTime: string | null; updatedTime: string | null; overdue: boolean;
};

export function EmployeeToday({ initialUser }: { initialUser: AppUser }) {
  const [user, setUser] = useState(initialUser);
  const [dateLabel, setDateLabel] = useState('');
  const [status, setStatus] = useState<TodayStatus>({ code: 'UNREGISTERED', label: '미등록', siteName: null, expectedEndTime: null, updatedTime: null, overdue: false });
  const [dialog, setDialog] = useState<'outside' | 'leave' | null>(null);
  const [siteName, setSiteName] = useState('');
  const [expectedEndTime, setExpectedEndTime] = useState('16:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const response = await fetch('/api/today');
    if (response.status === 401) return window.location.assign('/');
    if (!response.ok) return;
    const data = await response.json() as { user: AppUser; dateLabel: string; status: TodayStatus };
    setUser(data.user); setDateLabel(data.dateLabel); setStatus(data.status);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function changeStatus(nextStatus: DailyStatusCode) {
    setSaving(true); setError('');
    const response = await fetch('/api/today', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus, siteName, expectedEndTime }),
    });
    const data = await response.json() as { error?: string; status?: TodayStatus };
    if (!response.ok || !data.status) { setError(data.error ?? '상태를 변경하지 못했습니다.'); setSaving(false); return; }
    setStatus(data.status); setDialog(null); setSaving(false); setSiteName('');
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/');
  }

  return (
    <main className="employee-page">
      <section className="employee-shell" aria-labelledby="today-title">
        <header className="employee-brand"><span className="brand-mark">SJ</span><div><strong>삼정 직원현황</strong><span>직원 전용</span></div></header>
        <div className="employee-greeting"><p>안녕하세요</p><h1 id="today-title">{user.name}님</h1><span>{user.companyName}</span></div>
        <div className="today-date"><span>오늘</span><strong>{dateLabel || '대한민국 표준시'}</strong></div>
        <section className={`current-status status-${status.code.toLowerCase()}`}>
          <span>현재 상태</span><div className="status-line"><i />{status.label}</div>
          {status.code === 'OUTSIDE' && <dl className="outside-detail"><div><dt>현장</dt><dd>{status.siteName}</dd></div><div><dt>예상 종료</dt><dd>{status.expectedEndTime}{status.overdue && <em>예정시간 초과</em>}</dd></div></dl>}
          <p>{status.updatedTime ? `상태 변경 ${status.updatedTime}` : '오늘 상태를 선택해 주세요.'}</p>
        </section>
        {status.code === 'OUTSIDE' && <button className="outside-end-button" disabled={saving} onClick={() => changeStatus('WORK')} type="button">외근 종료</button>}
        <section className="status-actions" aria-label="오늘 상태 변경">
          <h2>오늘 상태 변경</h2>
          <button className="action-work" disabled={saving} onClick={() => changeStatus('WORK')} type="button">출근</button>
          <button className="action-outside" disabled={saving} onClick={() => { setError(''); setDialog('outside'); }} type="button">외근</button>
          <button className="action-leave" disabled={saving} onClick={() => { setError(''); setDialog('leave'); }} type="button">휴가</button>
        </section>
        <button className="logout-button" onClick={logout} type="button">로그아웃</button>
      </section>

      {dialog === 'outside' && <div className="modal-backdrop" role="presentation"><section aria-labelledby="outside-title" aria-modal="true" className="simple-modal" role="dialog"><h2 id="outside-title">외근 시작</h2><p>현장과 예상 종료시간만 입력해 주세요.</p><label>현장명<input autoFocus placeholder="예: 강남 OO빌딩" value={siteName} onChange={(event) => setSiteName(event.target.value)} /></label><label>예상 종료시간<input type="time" value={expectedEndTime} onChange={(event) => setExpectedEndTime(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}<div className="modal-actions"><button onClick={() => setDialog(null)} type="button">취소</button><button className="primary outside" disabled={saving} onClick={() => changeStatus('OUTSIDE')} type="button">외근 시작</button></div></section></div>}
      {dialog === 'leave' && <div className="modal-backdrop" role="presentation"><section aria-labelledby="leave-title" aria-modal="true" className="simple-modal confirm-modal" role="dialog"><span className="confirm-icon">휴</span><h2 id="leave-title">오늘 휴가로 등록하시겠습니까?</h2><p>등록 즉시 오늘 상태가 휴가로 변경됩니다.</p>{error && <p className="form-error">{error}</p>}<div className="modal-actions"><button onClick={() => setDialog(null)} type="button">취소</button><button className="primary leave" disabled={saving} onClick={() => changeStatus('LEAVE')} type="button">휴가 등록</button></div></section></div>}
    </main>
  );
}
