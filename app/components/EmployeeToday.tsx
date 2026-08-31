'use client';

import { useCallback, useEffect, useState } from 'react';
import { APP_VERSION } from '@/app/lib/app-version';
import type { EmployeeAction, OwnerStatusCode } from '@/app/lib/fms-domain';
import { connectionAwareMessage } from '@/app/lib/network-ux';
import { useAccessibleDialog } from '@/app/lib/useAccessibleDialog';
import { useDialogPresence } from '@/app/lib/useDialogPresence';
import type { AppUser } from '@/db/simple-service';

type TodayStatus = {
  code: OwnerStatusCode;
  label: string;
  siteName: string | null;
  expectedEndTime: string | null;
  updatedAt: string | null;
  updatedTime?: string | null;
  overdue?: boolean;
};

type TimelineItem = {
  id: number | string;
  eventType: string;
  label: string;
  time: string;
  occurredAt: string;
  source: string;
  actorName: string;
  note: string | null;
  siteName: string | null;
  expectedEndTime: string | null;
};

type TodayUser = Pick<AppUser, 'name' | 'companyName'>;

type TodayData = {
  user: TodayUser;
  date: string;
  dateLabel: string;
  status: TodayStatus;
  timeline: TimelineItem[];
};

type DialogKind = 'outside' | 'leave' | 'clockIn' | 'outsideEnd' | 'clockOut';

const emptyStatus: TodayStatus = {
  code: 'UNREGISTERED',
  label: '미등록',
  siteName: null,
  expectedEndTime: null,
  updatedAt: null,
  overdue: false,
};

const dialogAction: Record<DialogKind, EmployeeAction> = {
  outside: 'OUTSIDE_START',
  leave: 'LEAVE_FULL_DAY',
  clockIn: 'CLOCK_IN',
  outsideEnd: 'OUTSIDE_END',
  clockOut: 'CLOCK_OUT',
};

const confirmations: Partial<Record<DialogKind, { title: string; description: string; button: string }>> = {
  clockIn: { title: '오늘 출근할까요?', description: '확인하면 출근 시간이 기록됩니다.', button: '출근' },
  outsideEnd: { title: '외근을 종료할까요?', description: '확인하면 외근 종료 시간이 기록되고 출근 상태로 돌아갑니다.', button: '외근 종료' },
  clockOut: { title: '오늘 퇴근할까요?', description: '퇴근 후에는 오늘 근무 상태를 다시 변경할 수 없습니다.', button: '퇴근' },
  leave: { title: '오늘 휴가로 등록할까요?', description: '오늘 종일 휴가가 등록되면 근무 상태를 변경할 수 없습니다.', button: '휴가 등록' },
};

function statusClass(code: OwnerStatusCode) {
  return code.toLowerCase().replaceAll('_', '-');
}

function displayedUpdateTime(status: TodayStatus) {
  if (status.updatedTime) return status.updatedTime;
  if (!status.updatedAt) return null;
  const parsed = new Date(status.updatedAt);
  if (Number.isNaN(parsed.getTime())) return status.updatedAt;
  return new Intl.DateTimeFormat('ko-KR', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul',
  }).format(parsed);
}

export function EmployeeToday({ initialUser }: { initialUser: AppUser }) {
  const [user, setUser] = useState<TodayUser>(initialUser);
  const [dateLabel, setDateLabel] = useState('');
  const [status, setStatus] = useState<TodayStatus>(emptyStatus);
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [requestKey, setRequestKey] = useState('');
  const [siteName, setSiteName] = useState('');
  const [expectedEndTime, setExpectedEndTime] = useState('16:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialogPresence = useDialogPresence(dialog);
  const dialogKind = dialogPresence.value;
  const [dialogRef, onDialogKeyDown] = useAccessibleDialog(dialogPresence.mounted, () => {
    if (!saving) setDialog(null);
  }, dialogKind);

  const applyToday = useCallback((data: TodayData) => {
    setUser(data.user);
    setDateLabel(data.dateLabel ?? '');
    setStatus(data.status);
    setTimeline(data.timeline ?? []);
  }, []);

  const requestToday = useCallback(async () => {
    const response = await fetch('/api/today', { cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as Partial<TodayData> & { code?: string; error?: string };
    if (response.status === 401) {
      window.location.assign('/');
      return null;
    }
    if (data.code === 'PASSWORD_CHANGE_REQUIRED') {
      window.location.assign('/change-password');
      return null;
    }
    if (!response.ok || !data.user || !data.status) throw new Error(data.error ?? '오늘 상태를 불러오지 못했습니다.');
    return data as TodayData;
  }, []);

  useEffect(() => {
    let cancelled = false;
    requestToday()
      .then((data) => {
        if (!cancelled && data) applyToday(data);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setError(connectionAwareMessage(navigator.onLine,
          requestError instanceof Error ? requestError.message : '오늘 상태를 불러오지 못했습니다.'));
      });
    return () => { cancelled = true; };
  }, [applyToday, requestToday]);

  function openDialog(kind: DialogKind) {
    setError('');
    setRequestKey(crypto.randomUUID());
    setDialog(kind);
  }

  async function submitAction() {
    if (!dialogKind || !requestKey) return;
    setSaving(true);
    setError('');
    try {
      const action = dialogAction[dialogKind];
      const response = await fetch('/api/today', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          requestKey,
          ...(action === 'OUTSIDE_START' ? { siteName, expectedEndTime } : {}),
        }),
      });
      const data = await response.json().catch(() => ({})) as Partial<TodayData> & { error?: string; code?: string };
      if (data.code === 'PASSWORD_CHANGE_REQUIRED') {
        window.location.assign('/change-password');
        return;
      }
      if (!response.ok || !data.user || !data.status) throw new Error(data.error ?? '상태를 변경하지 못했습니다. 다시 시도해 주세요.');
      applyToday(data as TodayData);
      setDialog(null);
      setRequestKey('');
      setSiteName('');
    } catch (requestError) {
      setError(connectionAwareMessage(navigator.onLine,
        requestError instanceof Error ? requestError.message : '상태를 변경하지 못했습니다. 다시 시도해 주세요.'));
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/');
  }

  const confirmation = dialogKind ? confirmations[dialogKind] : null;
  const updateTime = displayedUpdateTime(status);

  return (
    <main className="employee-page">
      <section className="employee-shell" aria-labelledby="today-title">
        <header className="employee-brand"><span className="brand-mark">SJ</span><div><strong>삼정 직원현황</strong><span>직원 전용</span></div></header>
        <div className="employee-greeting"><p>안녕하세요</p><h1 id="today-title">{user.name}님</h1><span>{user.companyName}</span></div>
        <div className="today-date"><span>오늘</span><strong>{dateLabel || '대한민국 표준시'}</strong></div>
        <section aria-live="polite" className={`current-status status-${statusClass(status.code)}`}>
          <span>현재 상태</span><div className="status-line"><i />{status.label}</div>
          {status.code === 'OUTSIDE' && <dl className="outside-detail"><div><dt>현장</dt><dd>{status.siteName}</dd></div><div><dt>예상 종료</dt><dd>{status.expectedEndTime}{status.overdue && <em>예정시간 초과</em>}</dd></div></dl>}
          <p>{updateTime ? `상태 변경 ${updateTime}` : '오늘 상태를 선택해 주세요.'}</p>
        </section>

        <section className="status-actions" aria-label="오늘 상태 변경">
          <h2>오늘 할 일</h2>
          {status.code === 'UNREGISTERED' && <>
            <button className="action-work" disabled={saving} onClick={() => openDialog('clockIn')} type="button">출근</button>
            <button className="action-leave" disabled={saving} onClick={() => openDialog('leave')} type="button">휴가 등록</button>
          </>}
          {status.code === 'WORKING' && <>
            <button className="action-outside" disabled={saving} onClick={() => openDialog('outside')} type="button">외근 시작</button>
            <button className="action-clock-out" disabled={saving} onClick={() => openDialog('clockOut')} type="button">퇴근</button>
          </>}
          {status.code === 'OUTSIDE' && <>
            <button className="action-outside" disabled={saving} onClick={() => openDialog('outsideEnd')} type="button">외근 종료</button>
            <button className="action-clock-out" disabled={saving} onClick={() => openDialog('clockOut')} type="button">퇴근</button>
          </>}
          {status.code === 'OFF_WORK' && <p className="work-ended-note">오늘 근무가 종료되었습니다.</p>}
          {status.code === 'LEAVE' && <><button aria-disabled="true" className="action-work" disabled type="button">출근</button><p className="leave-locked-note">오늘은 휴가일입니다. 휴가 취소나 수정은 관리자에게 문의해 주세요.</p></>}
        </section>

        <section className="today-timeline" aria-labelledby="timeline-title">
          <div className="timeline-heading"><h2 id="timeline-title">오늘 상태 타임라인</h2><span>{timeline.length}건</span></div>
          {timeline.length === 0
            ? <p className="timeline-empty">아직 기록된 상태가 없습니다.</p>
            : <ol>{timeline.map((item) => <li key={item.id}><time dateTime={item.occurredAt}>{item.time}</time><span><strong>{item.label}</strong>{item.siteName && <small>{item.siteName}{item.expectedEndTime ? ` · 예상 ${item.expectedEndTime}` : ''}</small>}{item.note && <small>{item.note}</small>}</span></li>)}</ol>}
        </section>

        {!dialogPresence.mounted && error && <p className="form-error page-error" role="alert">{error}</p>}
        <div className="employee-account-links"><a href="/change-password">비밀번호 변경</a><button className="logout-button" onClick={logout} type="button">로그아웃</button></div>
        <small className="app-version employee-version">삼정 FMS {APP_VERSION}</small>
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
            <label>현장명<input autoFocus maxLength={80} placeholder="예: 강남 OO빌딩" value={siteName} onChange={(event) => setSiteName(event.target.value)} /></label>
            <label>예상 종료시간<input type="time" value={expectedEndTime} onChange={(event) => setExpectedEndTime(event.target.value)} /></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-actions"><button disabled={saving} onClick={() => setDialog(null)} type="button">취소</button><button className="primary outside" disabled={saving || !siteName.trim() || !expectedEndTime} onClick={() => void submitAction()} type="button">{saving ? '저장 중…' : '외근 시작'}</button></div>
          </> : <>
            <span className="confirm-icon">{dialogKind === 'leave' ? '휴' : dialogKind === 'clockOut' ? '퇴' : '확'}</span>
            <h2 id="employee-action-title">{confirmation?.title}</h2>
            <p>{confirmation?.description}</p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-actions"><button disabled={saving} onClick={() => setDialog(null)} type="button">취소</button><button className={`primary ${dialogKind === 'leave' ? 'leave' : ''}`} disabled={saving} onClick={() => void submitAction()} type="button">{saving ? '저장 중…' : confirmation?.button}</button></div>
          </>}
        </section>
      </div>}
    </main>
  );
}
