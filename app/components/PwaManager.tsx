'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { isAuthenticatedAppPath } from '@/app/lib/network-ux';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const INSTALL_DISMISSED_KEY = 'samjung-fms.install-prompt-dismissed';

export function PwaManager() {
  const pathname = usePathname();
  const [online, setOnline] = useState(true);
  const [restored, setRestored] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const updateRequested = useRef(false);

  useEffect(() => {
    const initialStateTimer = window.setTimeout(() => setOnline(navigator.onLine), 0);
    let restoredTimer = 0;
    const onOffline = () => { setOnline(false); setRestored(false); };
    const onOnline = () => {
      setOnline(true);
      setRestored(true);
      window.clearTimeout(restoredTimer);
      restoredTimer = window.setTimeout(() => setRestored(false), 3000);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearTimeout(initialStateTimer);
      window.clearTimeout(restoredTimer);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    let registration: ServiceWorkerRegistration | null = null;
    let disposed = false;
    const observeWorker = (worker: ServiceWorker) => {
      worker.addEventListener('statechange', () => {
        if (!disposed && worker.state === 'installed' && navigator.serviceWorker.controller) {
          setWaitingWorker(worker);
        }
      });
    };
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((nextRegistration) => {
        if (disposed) return;
        registration = nextRegistration;
        if (registration.waiting) setWaitingWorker(registration.waiting);
        if (registration.installing) observeWorker(registration.installing);
        registration.addEventListener('updatefound', () => {
          if (registration?.installing) observeWorker(registration.installing);
        });
      })
      .catch(() => undefined);
    const onControllerChange = () => {
      if (updateRequested.current) window.location.reload();
    };
    const checkForUpdate = () => {
      if (document.visibilityState === 'visible') void registration?.update();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    document.addEventListener('visibilitychange', checkForUpdate);
    window.addEventListener('focus', checkForUpdate);
    return () => {
      disposed = true;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', checkForUpdate);
      window.removeEventListener('focus', checkForUpdate);
    };
  }, []);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (!isAuthenticatedAppPath(pathname) || standalone
      || window.localStorage.getItem(INSTALL_DISMISSED_KEY)) return;
    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [pathname]);

  function activateUpdate() {
    if (!waitingWorker) return;
    updateRequested.current = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  }

  function dismissInstall() {
    window.localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    setInstallPrompt(null);
  }

  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'dismissed') {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    }
    setInstallPrompt(null);
  }

  return <>
    {!online && <div className="pwa-network-notice" role="status">인터넷 연결을 확인해 주세요. 출결 기록은 오프라인에서 저장되지 않습니다.</div>}
    {online && restored && <div className="pwa-network-notice restored" role="status">인터넷 연결이 복구되었습니다.</div>}
    <div className="pwa-action-stack" aria-live="polite">
      {waitingWorker && <section className="pwa-action-card">
        <div><strong>새 버전이 준비되었습니다.</strong><span>저장 중인 작업을 마친 뒤 새로고침해 주세요.</span></div>
        <button onClick={activateUpdate} type="button">새로고침</button>
      </section>}
      {!waitingWorker && installPrompt && <section className="pwa-action-card">
        <div><strong>삼정 FMS 설치</strong><span>이 기기에 설치하면 바탕화면이나 홈 화면에서 빠르게 열 수 있습니다.</span></div>
        <div className="pwa-action-buttons"><button className="secondary" onClick={dismissInstall} type="button">나중에</button><button onClick={() => void install()} type="button">설치</button></div>
      </section>}
    </div>
  </>;
}
