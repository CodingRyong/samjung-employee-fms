import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { listOwnerDashboard, operationErrorResponse } from '@/db/fms-operations';
import { listOwnerWorkRecords } from '@/db/admin-operations';
import { koreanDate } from '@/db/simple-service';

export async function GET() {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  try {
    const today = koreanDate();
    const fromDate = new Date(new Date(`${today}T12:00:00+09:00`).getTime() - 6 * 86_400_000);
    const from = koreanDate(fromDate);
    const [dashboard, review] = await Promise.all([
      listOwnerDashboard(auth.user),
      listOwnerWorkRecords(auth.user, { view: 'monthly', from, to: today, reviewOnly: true, pageSize: 20 }),
    ]);
    return NextResponse.json({ ...dashboard, reviewIssues: review.items,
      reviewIssueCount: review.pagination.total, reviewFrom: from, reviewTo: today });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
