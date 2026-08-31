export const PRIMARY_PRODUCTION_HOST = 'samjung-operations-fms.sanjung6114.chatgpt.site';

const LOCAL_DEVELOPMENT_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function configuredProductionHosts(value?: string) {
  const hosts = new Set([PRIMARY_PRODUCTION_HOST]);
  for (const candidate of (value ?? '').split(',')) {
    const host = candidate.trim().toLowerCase();
    if (host && /^[a-z0-9.-]+(?::\d+)?$/.test(host)) hosts.add(host);
  }
  return hosts;
}

export function requestHostAllowed(
  requestUrl: string,
  configuredHosts?: string,
  production = process.env.NODE_ENV === 'production',
) {
  const url = new URL(requestUrl);
  if (!production) return LOCAL_DEVELOPMENT_HOSTS.has(url.hostname.toLowerCase());
  return url.protocol === 'https:' && configuredProductionHosts(configuredHosts).has(url.host.toLowerCase());
}

export const PRODUCTION_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
].join('; ');

export function applyProductionSecurityHeaders(headers: Headers, pathname: string) {
  headers.set('Content-Security-Policy', PRODUCTION_CONTENT_SECURITY_POLICY);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (pathname.startsWith('/api/')) headers.set('Cache-Control', 'private, no-store');
  if (pathname === '/sw.js') {
    headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    headers.set('Service-Worker-Allowed', '/');
  }
  if (pathname === '/manifest.webmanifest') headers.set('Cache-Control', 'no-cache, must-revalidate');
}

