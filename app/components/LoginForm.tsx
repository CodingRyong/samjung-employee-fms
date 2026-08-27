'use client';

import { useState } from 'react';
import { FmsCampaign } from '@/app/components/FmsCampaign';

export function LoginForm() {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
        setError(data.error ?? '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        setLoading(false);
        return;
      }
      window.location.assign(data.redirectTo ?? '/today');
    } catch {
      setError('서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <FmsCampaign />
      <section className="login-panel" aria-labelledby="login-title">
        <header className="login-brand"><span className="brand-mark">SJ</span><strong>삼정 직원현황</strong></header>
        <div className="login-copy"><span>직원 전용 FMS</span><h1 id="login-title">간편 로그인</h1><p>회사에서 안내받은 아이디와 비밀번호를 입력해 주세요.</p></div>
        <form className="login-form" onSubmit={submit}>
          <label>로그인 아이디<input autoComplete="username" autoFocus maxLength={40} value={loginId} onChange={(event) => setLoginId(event.target.value)} /></label>
          <label>
            비밀번호
            <span className="password-input-wrap">
              <input autoComplete="current-password" maxLength={128} type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} />
              <button aria-label={`비밀번호 ${showPassword ? '숨기기' : '보기'}`} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)} type="button">{showPassword ? '숨기기' : '보기'}</button>
            </span>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button disabled={loading} type="submit">{loading ? '확인 중…' : '로그인'}</button>
        </form>
        <footer><span>삼정건설이엔지</span><span>삼정이엔씨건축사사무소</span><span>삼정이엔엠</span></footer>
      </section>
    </main>
  );
}
