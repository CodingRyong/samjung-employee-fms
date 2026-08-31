import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { getOwnerEmployeeDetail } from '@/db/admin-operations';
import { operationErrorResponse } from '@/db/fms-operations';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const { id } = await context.params;
  try {
    return NextResponse.json({ employee: await getOwnerEmployeeDetail(auth.user, Number(id)) });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
