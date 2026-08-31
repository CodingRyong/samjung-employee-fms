export const OFFLINE_ERROR_MESSAGE = '인터넷 연결을 확인해 주세요. 연결 후 다시 시도해 주세요.';

export function connectionAwareMessage(isOnline: boolean, fallback: string) {
  return isOnline ? fallback : OFFLINE_ERROR_MESSAGE;
}

export function isAuthenticatedAppPath(pathname: string) {
  return pathname === '/today'
    || pathname === '/owner'
    || pathname.startsWith('/owner/')
    || pathname === '/platform'
    || pathname.startsWith('/platform/');
}

