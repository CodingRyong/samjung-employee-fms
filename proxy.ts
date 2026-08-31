import { env } from 'cloudflare:workers';
import { NextResponse, type NextRequest } from 'next/server';
import {
  applyProductionSecurityHeaders,
  requestHostAllowed,
} from '@/app/lib/production-security';

function secured(response: NextResponse, pathname: string) {
  if (process.env.NODE_ENV === 'production') applyProductionSecurityHeaders(response.headers, pathname);
  return response;
}

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const localProduction = env.FMS_APP_ENVIRONMENT === 'local-production';
  if (process.env.NODE_ENV === 'production'
    && !requestHostAllowed(request.url, env.FMS_TRUSTED_HOSTS, !localProduction)) {
    const response = pathname.startsWith('/api/')
      ? NextResponse.json({ error: '허용되지 않은 접속 주소입니다.' }, { status: 421 })
      : new NextResponse('허용되지 않은 접속 주소입니다.', { status: 421 });
    return secured(response, pathname);
  }
  return secured(NextResponse.next(), pathname);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
