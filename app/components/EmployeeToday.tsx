'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAccessibleDialog } from '@/app/lib/useAccessibleDialog';
import { useDialogPresence } from '@/app/lib/useDialogPresence';
import type { AppUser, DailyStatusCode } from '@/db/simple-service';

type TodayStatus = {
  code: DailyStatusCode | 'UNREGISTERED';
  label: string;
  siteName: string | null;
  expectedEndTime: string | null;
  updatedTime: string | null;
  overdue: boolean;
};

type DialogKind = 'outside' | 'leave' | 'work' | 'outsideEnd';

const emptyStatus: TodayStatus = {
  code: 'UNREGISTERED', label: '미등록', siteName: null,
  expectedEndTime: null, updatedTime: null, overdue: false,
};

export function EmployeeToday({ initialUser }: { initialUser: AppUser }) {
  const [user, setUser] = useState(initialUser);
  const [dateLabel, setDateLabel] = useState('');
  const [status, setStatus] = useState<TodayStatus>(emptyStatus);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [siteName, setSiteName] = useState('');
  const [expectedEndTime, setExpectedEndTime] = useState('16:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialogPresence = useDialogPresence(dialog);
  const dialogKind = dialogPresence.value;
  const [dialogRef, onDialogKeyDown] = useAccessibleDialog(dialogPresence.mounted, () => {
    if (!saving) setDialog(null);
  }, dialogKind);

  const requestToday = useCallback(async () => {
    const response = await fetch('/api/today', { cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as {
      user?: AppUser; dateLabel?: string; status?: TodayStatus; code?: string; error?: string;
    };
    if (response.status === 401) {
      window.location.assign('/');
      return null;
    }
    if (data.code === 'PASSWORD_CHANGE_REQUIRED') {
      window.location.assign('/change-password');
      return null;
    }
    if (!response.ok || !data.user || !data.status) throw new Error(data.error ?? '오늘 상태를 불러오지 못했습니다.');
    return { user: data.user, dateLabel: data.dateLabel ?? '', status: data.status };
  }, []);

  useEffect(() => {
    let cancelled = false;
    requestToday()
      .then((data) => {
        if (!cancelled && data) {
          setUser(data.user);
          setDateLabel(data.dateLabel);
          setStatus(data.status);
        }
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setError(requestError instanceof Error ? requestError.message : '오늘 상태를 불러오지 못했습니다.');
      });
    return () => { cancelled = true; };
  }, [requestToday]);

  function openDialog(kind: DialogKind) {
    setError('');
    setDialog(kind);
  }

  async function changeStatus(nextStatus: DailyStatusCode) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/today', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus, siteName, expectedEndTime }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; status?: TodayStatus; code?: string };
      if (data.code === 'PASSWORD_CHANGE_REQUIRED') {
        window.location.assign('/change-password');
        return;
      }
      if (!response.ok || !data.status) throw new Error(data.error ?? '상태를 변경하지 못했습니다.');
      setStatus(data.status);
      setDialog(null);
      setSiteName('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '상태를 변경하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/');
  }

  const confirmation = dialogKind === 'work'
    ? { title: '오늘 출근으로 등록할까요?', description: '확인하면 오늘 상태가 출근으로 변경됩니다.', button: '출근 등록' }
    : dialogKind === 'outsideEnd'
      ? { title: '외근을 종료할까요?', description: '확인하면 오늘 상태가 다시 출근으로 변경됩니다.', button: '외근 종료' }
      : dialogKind === 'leave'
        ? { title: '오늘 휴가로 등록할까요?', description: '등록 즉시 오늘 상태가 휴가로 변경됩니다.', button: '휴가 등록' }
        : null;

  return (
    <main className="employee-page">
      <section className="employee-shell" aria-labelledby="today-title">
        <header className="employee-brand"><span className="brand-mark">SJ</span><div><strong>삼정 직원현황</strong><span>직원 전용</span></div></header>
        <div className="employee-greeting"><p>안녕하세요</p><h1 id="today-title">{user.name}님</h1><span>{user.companyName}</span></div>
        <div className="today-date"><span>오늘</span><strong>{dateLabel || '대한민국 표준시'}</strong></div>
        <section aria-live="polite" className={`current-status status-${status.code.toLowerCase()}`}>
          <span>현재 상태</span><div className="status-line"><i />{status.label}</div>
          {status.code === 'OUTSIDE' && <dl className="outside-detail"><div><dt>현장</dt><dd>{status.siteName}</dd></div><div><dt>예상 종료</dt><dd>{status.expectedEndTime}{status.overdue && <em>예정시간 초과</em>}</dd></div></dl>}
          <p>{status.updatedTime ? `상태 변경 ${status.updatedTime}` : '오늘 상태를 선택해 주세요.'}</p>
        </section>
        {status.code === 'OUTSIDE' && <button className="outside-end-button" disabled={saving} onClick={() => openDialog('outsideEnd')} type="button">외근 종료</button>}
        <section className="status-actions" aria-label="오늘 상태 변경">
          <h2>오늘 상태 변경</h2>
          <button aria-pressed={status.code === 'WORK'} className={`action-work ${status.code === 'WORK' ? 'current' : ''}`} disabled={saving} onClick={() => openDialog('work')} type="button">출근</button>
          <button aria-pressed={status.code === 'OUTSIDE'} className={`action-outside ${status.code === 'OUTSIDE' ? 'current' : ''}`} disabled={saving} onClick={() => openDialog('outside')} type="button">외근</button>
          <button aria-pressed={status.code === 'LEAVE'} className={`action-leave ${status.code === 'LEAVE' ? 'current' : ''}`} disabled={saving} onClick={() => openDialog('leave')} type="button">휴가</button>
        </section>
        {!dialogPresence.mounted && error && <p className="form-error page-error" role="alert">{error}</p>}
        <div className="employee-account-links"><a href="/change-password">비밀번호 변경</a><button className="logout-button" onClick={logout} type="button">로그아웃</button></div>
      </section>

      {dialogKind && <div className="modal-backdrop" data-state={dialogPresence.state} onMouseDown={(event) => {
        if (!saving && event.target === event.currentTarget) setDialog(null);
      }} role="presentation">
        <section
          aria-labelledby="employee-action-title"
          aria-modal="true"
          className={`simple-modal ${dialogKind === 'outside' ? '' : 'confirm-modal'}`}
          onKeyDown={onDialogKeyDown}
          ref={dialogRef}
          role="dialog"
          tabIndex={-1}
        >
          {dialogKind === 'outside' ? <>
            <h2 id="employee-action-title">외근 시작</h2>
            <p>현장과 예상 종료시간만 입력해 주세요.</p>
            <label>현장명<input maxLength={80} placeholder="예: 강남 OO빌딩" value={siteName} onChange={(event) => setSiteName(event.target.value)} /></label>
            <label>예상 종료시간<input type="time" value={expectedEndTime} onChange={(event) => setExpectedEndTime(event.target.value)} /></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-actions"><button disabled={saving} onClick={() => setDialog(null)} type="button">취소</button><button className="primary outside" disabled={saving} onClick={() => changeStatus('OUTSIDE')} type="button">외근 시작</button></div>
          </> : <>
            <span className="confirm-icon">{dialogKind === 'leave' ? '휴' : '확'}</span>
            <h2 id="employee-action-title">{confirmation?.title}</h2>
            <p>{confirmation?.description}</p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-actions"><button disabled={saving} onClick={() => setDialog(null)} type="button">취소</button><button className={`primary ${dialogKind === 'leave' ? 'leave' : ''}`} disabled={saving} onClick={() => changeStatus(dialogKind === 'leave' ? 'LEAVE' : 'WORK')} type="button">{confirmation?.button}</button></div>
          </>}
        </section>
      </div>}
    </main>
  );
}
