'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- Vinext client links fail in the Sites runtime, so a full document navigation is intentional. */
import { useState } from 'react';
import { FmsCampaign } from '@/app/components/FmsCampaign';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PASSWORD_REQUIREMENTS } from '@/app/lib/password-policy';

export function ChangePasswordForm({ forced, userName }: { forced: boolean; userName: string }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('새 비밀번호 확인이 일치하지 않습니다.');
      return;
    }
    setSaving(true);
    setError('');
    const response = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await response.json().catch(() => ({})) as { error?: string; redirectTo?: string };
    if (!response.ok) {
      setError(data.error ?? '비밀번호를 변경하지 못했습니다.');
      setSaving(false);
      return;
    }
    window.location.assign(data.redirectTo ?? '/');
  }

  return (
    <main className="login-page">
      <FmsCampaign />
      <section className="login-panel password-change-panel" aria-labelledby="password-change-title">
        <header className="login-brand"><span className="brand-mark">SJ</span><strong>삼정 직원현황</strong></header>
        <div className="login-copy">
          <span>{forced ? '보안을 위한 필수 절차' : '계정 보안'}</span>
          <h1 id="password-change-title">비밀번호 변경</h1>
          <p>{userName}님, {forced ? '계속 사용하려면 개인 비밀번호로 변경해 주세요.' : '새 비밀번호를 안전하게 설정해 주세요.'}</p>
        </div>
        <form className="login-form" onSubmit={submit}>
          <label>현재 비밀번호<input autoComplete="current-password" maxLength={PASSWORD_MAX_LENGTH} type={showPasswords ? 'text' : 'password'} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
          <label>새 비밀번호<input autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} type={showPasswords ? 'text' : 'password'} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
          <label>새 비밀번호 확인<input autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} type={showPasswords ? 'text' : 'password'} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
          <button aria-pressed={showPasswords} className="password-visibility-button" onClick={() => setShowPasswords((value) => !value)} type="button">비밀번호 {showPasswords ? '숨기기' : '보기'}</button>
          <p className="password-help">{PASSWORD_REQUIREMENTS}</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button disabled={saving} type="submit">{saving ? '변경 중…' : '비밀번호 변경'}</button>
        </form>
        {!forced && <a className="back-link" href="/">이전 화면으로 돌아가기</a>}
      </section>
    </main>
  );
}
