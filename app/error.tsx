'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { APP_VERSION } from '@/app/lib/app-version';

export default function AppError({ error, reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(JSON.stringify({ event: 'ui.route_error', digest: error.digest ?? 'unavailable' }));
  }, [error.digest]);
  return <main className="app-error-page">
    <section className="app-error-card" aria-labelledby="app-error-title">
      <span className="brand-mark">SJ</span>
      <h1 id="app-error-title">화면을 불러오지 못했습니다.</h1>
      <p>잠시 후 다시 시도해 주세요. 입력 중이던 내용은 저장되지 않았을 수 있습니다.</p>
      <div className="app-error-actions"><button onClick={reset} type="button">다시 시도</button><Link href="/">로그인 화면</Link></div>
      <small>{APP_VERSION}</small>
    </section>
  </main>;
}
