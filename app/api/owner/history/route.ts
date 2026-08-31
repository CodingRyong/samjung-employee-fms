import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { listOwnerHistory, operationErrorResponse } from '@/db/fms-operations';

export async function GET(request: Request) {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const search = new URL(request.url).searchParams;
  const companyId = search.get('companyId');
  try {
    return NextResponse.json(await listOwnerHistory(auth.user, {
      date: search.get('date') ?? undefined,
      employee: search.get('employee') ?? undefined,
      companyId: companyId ? Number(companyId) : undefined,
      eventType: search.get('eventType') ?? undefined,
    }));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
