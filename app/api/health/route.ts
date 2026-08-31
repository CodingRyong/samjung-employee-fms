import { NextResponse } from 'next/server';
import { APP_VERSION } from '@/app/lib/app-version';
import { operationalLog, safeErrorType } from '@/app/lib/operational-log';
import { getProductionDatabaseReadiness } from '@/db/simple-service';

export const dynamic = 'force-dynamic';

export async function GET() {
  const checkedAt = new Date().toISOString();
  try {
    const readiness = await getProductionDatabaseReadiness();
    const ready = readiness.ready;
    return NextResponse.json({
      status: ready ? 'ok' : 'degraded',
      database: ready ? 'ok' : 'not-ready',
      version: APP_VERSION,
      checkedAt,
    }, {
      status: ready ? 200 : 503,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    operationalLog('error', 'health.database.unavailable', { errorType: safeErrorType(error) });
    return NextResponse.json({
      status: 'degraded', database: 'unavailable', version: APP_VERSION, checkedAt,
    }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
}

