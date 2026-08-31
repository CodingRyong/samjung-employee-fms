import { NextResponse } from 'next/server';
import { isRecordHealth } from '@/app/lib/attendance-summary';
import { DISPLAY_STATUS_CODES, STATUS_EVENT_TYPES, type OwnerStatusCode, type StatusEventType } from '@/app/lib/fms-domain';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { listOwnerCorrections, listOwnerWorkRecords } from '@/db/admin-operations';
import { operationErrorResponse } from '@/db/fms-operations';

function numberParam(search: URLSearchParams, name: string) {
  const value = search.get(name);
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

export async function GET(request: Request) {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const search = new URL(request.url).searchParams;
  try {
    if (search.get('view') === 'corrections') {
      return NextResponse.json(await listOwnerCorrections(auth.user, {
        from: search.get('from') ?? undefined,
        to: search.get('to') ?? undefined,
        companyId: numberParam(search, 'company'),
        employee: search.get('employee') ?? undefined,
        employeeId: numberParam(search, 'employeeId'),
        editor: search.get('editor') ?? undefined,
        page: numberParam(search, 'page'),
        pageSize: numberParam(search, 'pageSize'),
      }));
    }
    const health = search.get('health');
    const eventType = search.get('event');
    const status = search.get('status');
    return NextResponse.json(await listOwnerWorkRecords(auth.user, {
      view: search.get('view') === 'monthly' ? 'monthly' : 'daily',
      date: search.get('date') ?? undefined,
      month: search.get('month') ?? undefined,
      from: search.get('from') ?? undefined,
      to: search.get('to') ?? undefined,
      companyId: numberParam(search, 'company'),
      employee: search.get('employee') ?? undefined,
      employeeId: numberParam(search, 'employeeId'),
      health: isRecordHealth(health) ? health : undefined,
      reviewOnly: search.get('review') === '1',
      eventType: STATUS_EVENT_TYPES.includes(eventType as StatusEventType) ? eventType as StatusEventType : undefined,
      status: DISPLAY_STATUS_CODES.includes(status as OwnerStatusCode) ? status as OwnerStatusCode : undefined,
      page: numberParam(search, 'page'),
      pageSize: numberParam(search, 'pageSize'),
    }));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
