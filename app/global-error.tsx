'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { APP_VERSION } from '@/app/lib/app-version';

export default function GlobalError({ error, reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(JSON.stringify({ event: 'ui.global_error', digest: error.digest ?? 'unavailable' }));
  }, [error.digest]);
  return <html lang="ko"><body><main className="app-error-page">
    <section className="app-error-card" aria-labelledby="global-error-title">
      <span className="brand-mark">SJ</span>
      <h1 id="global-error-title">FMS를 시작하지 못했습니다.</h1>
      <p>잠시 후 다시 시도하거나 로그인 화면으로 이동해 주세요.</p>
      <div className="app-error-actions"><button onClick={reset} type="button">다시 시도</button><Link href="/">로그인 화면</Link></div>
      <small>{APP_VERSION}</small>
    </section>
  </main></body></html>;
}
