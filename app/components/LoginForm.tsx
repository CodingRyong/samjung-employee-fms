'use client';

import { useState } from 'react';
import { FmsCampaign } from '@/app/components/FmsCampaign';

export function LoginForm() {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const credentialsMissing = !loginId.trim() || !password;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (credentialsMissing || loading) return;
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginId, password }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; redirectTo?: string };
      if (!response.ok) {
        setError(response.status === 429
          ? data.error ?? '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.'
          : response.status >= 500
            ? '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.'
            : '아이디 또는 비밀번호를 확인해 주세요.');
        setLoading(false);
        return;
      }
      setLeaving(true);
      const redirectDelay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180;
      window.setTimeout(() => window.location.assign(data.redirectTo ?? '/today'), redirectDelay);
    } catch {
      setError('서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      setLoading(false);
    }
  }

  return (
    <main className={`login-page fms-login-page${leaving ? ' is-leaving' : ''}`}>
      <FmsCampaign operational />
      <section className="login-panel fms-login-panel" aria-labelledby="login-title">
        <header className="login-brand">
          <span className="brand-mark login-brand-mark">SJ</span>
          <strong>삼정 FMS</strong>
        </header>
        <div className="login-copy">
          <h1 id="login-title">FMS 로그인</h1>
          <p>회사에서 발급받은 계정으로 로그인하세요.</p>
        </div>
        <form aria-busy={loading} className="login-form" onSubmit={submit}>
          <div className="login-field">
            <label htmlFor="login-id">아이디</label>
            <input
              autoCapitalize="none"
              autoComplete="username"
              id="login-id"
              maxLength={40}
              name="username"
              spellCheck={false}
              value={loginId}
              onChange={(event) => setLoginId(event.target.value)}
            />
          </div>
          <div className="login-field">
            <label htmlFor="login-password">비밀번호</label>
            <span className="password-input-wrap">
              <input
                autoComplete="current-password"
                id="login-password"
                maxLength={128}
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button aria-label={`비밀번호 ${showPassword ? '숨기기' : '보기'}`} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)} type="button">{showPassword ? '숨기기' : '보기'}</button>
            </span>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="login-submit" disabled={loading || credentialsMissing} type="submit">{loading ? '로그인 중…' : '로그인'}</button>
        </form>
        <p className="login-help">
          로그인에 문제가 있나요?
          <strong>관리자에게 문의해주세요.</strong>
        </p>
      </section>
    </main>
  );
}
