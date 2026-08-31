import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { listOwnerDashboard, operationErrorResponse } from '@/db/fms-operations';

export async function GET() {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json(await listOwnerDashboard(auth.user));
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
