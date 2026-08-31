import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { ensureSimpleDatabase, getSimpleD1, koreanTime } from '@/db/simple-service';

export async function GET(request: Request) {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  await ensureSimpleDatabase();
  const search = new URL(request.url).searchParams;
  const action = search.get('action')?.trim().slice(0, 60) ?? '';
  const targetType = search.get('targetType')?.trim().slice(0, 60) ?? '';
  const rows = await getSimpleD1().prepare(`SELECT a.id, a.company_id, c.name AS company_name,
      a.target_type, a.target_id, a.action, a.reason, a.before_json, a.after_json,
      a.created_at, actor.name AS actor_name
    FROM fms_audit_logs a
    JOIN fms_users actor ON actor.id = a.actor_user_id
      AND (actor.organization_id = a.organization_id OR actor.role = 'PLATFORM_ADMIN')
    LEFT JOIN fms_companies c ON c.id = a.company_id AND c.organization_id = a.organization_id
    WHERE a.organization_id = ? AND (? = '' OR a.action = ?) AND (? = '' OR a.target_type = ?)
    ORDER BY a.created_at DESC, a.id DESC LIMIT 200`)
    .bind(auth.user.organizationId, action, action, targetType, targetType)
    .all<Record<string, unknown>>();
  return NextResponse.json({ items: rows.results.map((row) => ({
    id: Number(row.id), companyId: row.company_id === null ? null : Number(row.company_id),
    companyName: row.company_name ? String(row.company_name) : null,
    targetType: String(row.target_type), targetId: Number(row.target_id), action: String(row.action),
    reason: String(row.reason), actorName: String(row.actor_name), createdAt: String(row.created_at),
    time: koreanTime(new Date(String(row.created_at))),
  })) });
}
