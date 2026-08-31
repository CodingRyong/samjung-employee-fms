import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { isRequestKey, normalizeAdminReason } from '@/app/lib/fms-domain';
import { enforceMutationRateLimit } from '@/app/lib/mutation-rate-limit';
import { validateMutationRequest } from '@/app/lib/request-security';
import { auditStatement, operationErrorResponse } from '@/db/fms-operations';
import { ensureSimpleDatabase, getSimpleD1 } from '@/db/simple-service';

const codePattern = /^[A-Z0-9_]{2,40}$/;

export async function GET() {
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  await ensureSimpleDatabase();
  const rows = await getSimpleD1().prepare(`SELECT c.id, c.code, c.name, c.status, c.timezone,
      c.created_at, c.updated_at,
      COUNT(CASE WHEN u.role = 'EMPLOYEE' AND u.deleted_at IS NULL THEN 1 END) AS employee_count
    FROM fms_companies c LEFT JOIN fms_users u ON u.company_id = c.id
      AND u.organization_id = c.organization_id
    WHERE c.organization_id = ? GROUP BY c.id ORDER BY c.status, c.name`)
    .bind(auth.user.organizationId).all<Record<string, unknown>>();
  return NextResponse.json({ companies: rows.results.map((row) => ({
    id: Number(row.id), code: String(row.code), name: String(row.name), status: String(row.status),
    timezone: String(row.timezone), employeeCount: Number(row.employee_count),
    createdAt: String(row.created_at), updatedAt: String(row.updated_at),
  })) });
}

export async function POST(request: Request) {
  const issue = validateMutationRequest(request);
  if (issue) return NextResponse.json({ error: issue.error }, { status: issue.status });
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:directory');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as {
    name?: string; code?: string; requestKey?: unknown;
  } | null;
  const name = body?.name?.trim().slice(0, 80) ?? '';
  const code = body?.code?.trim().toUpperCase().slice(0, 40) ?? '';
  if (!name || !codePattern.test(code) || !isRequestKey(body?.requestKey)) {
    return NextResponse.json({ error: '회사명과 회사 코드를 확인해 주세요.' }, { status: 400 });
  }
  try {
    await ensureSimpleDatabase();
    const db = getSimpleD1();
    const duplicate = await db.prepare('SELECT id FROM fms_companies WHERE code = ? OR name = ?')
      .bind(code, name).first();
    if (duplicate) {
      return NextResponse.json({ error: '현재 호환 정책상 회사명과 코드는 서비스 전체에서 고유해야 합니다.' }, { status: 409 });
    }
    const now = new Date().toISOString();
    await db.batch([
      db.prepare(`INSERT INTO fms_companies
        (organization_id, code, name, status, timezone, created_at, updated_at)
        VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?)`)
        .bind(auth.user.organizationId, code, name, auth.user.organizationTimezone, now, now),
      db.prepare(`INSERT INTO fms_audit_logs
        (organization_id, company_id, actor_user_id, target_type, target_id, action, request_key,
          before_json, after_json, reason, created_at)
        SELECT c.organization_id, c.id, ?, 'COMPANY', c.id, 'COMPANY_CREATE', ?, 'null', ?,
          '회사 추가', ? FROM fms_companies c
        WHERE c.organization_id = ? AND c.code = ?`)
        .bind(auth.user.id, `${body?.requestKey}_audit`, JSON.stringify({ name, code, status: 'ACTIVE' }),
          now, auth.user.organizationId, code),
    ]);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const result = operationErrorResponse(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}

export async function PATCH(request: Request) {
  const issue = validateMutationRequest(request);
  if (issue) return NextResponse.json({ error: issue.error }, { status: issue.status });
  const auth = await requireOrgAdmin();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:directory');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as {
    id?: number; name?: string; status?: string; reason?: unknown; requestKey?: unknown;
  } | null;
  const id = Number(body?.id);
  const name = body?.name?.trim().slice(0, 80) ?? '';
  const status = body?.status;
  const reason = normalizeAdminReason(body?.reason);
  if (!Number.isInteger(id) || !name || !['ACTIVE', 'INACTIVE'].includes(status ?? '')
    || !reason || !isRequestKey(body?.requestKey)) {
    return NextResponse.json({ error: '회사 정보와 변경 사유를 확인해 주세요.' }, { status: 400 });
  }
  try {
    await ensureSimpleDatabase();
    const db = getSimpleD1();
    const company = await db.prepare(`SELECT id, code, name, status FROM fms_companies
      WHERE organization_id = ? AND id = ?`).bind(auth.user.organizationId, id)
      .first<Record<string, unknown>>();
    if (!company) return NextResponse.json({ error: '회사를 찾을 수 없습니다.' }, { status: 404 });
    if (status === 'INACTIVE' && id === auth.user.companyId) {
      return NextResponse.json({ error: '현재 관리자 계정이 속한 회사는 비활성화할 수 없습니다.' }, { status: 409 });
    }
    const duplicate = await db.prepare('SELECT id FROM fms_companies WHERE name = ? AND id != ?')
      .bind(name, id).first();
    if (duplicate) return NextResponse.json({ error: '이미 사용 중인 회사명입니다.' }, { status: 409 });
    const before = { name: String(company.name), code: String(company.code), status: String(company.status) };
    const after = { ...before, name, status };
    const now = new Date().toISOString();
    const statements: D1PreparedStatement[] = [
      db.prepare(`UPDATE fms_companies SET name = ?, status = ?, updated_at = ?
        WHERE organization_id = ? AND id = ?`).bind(name, status, now, auth.user.organizationId, id),
      auditStatement(db, {
        organizationId: auth.user.organizationId, companyId: id, actorUserId: auth.user.id,
        targetType: 'COMPANY', targetId: id, action: 'COMPANY_UPDATE',
        requestKey: `${body.requestKey}_audit`, before, after, reason, createdAt: now,
      }),
    ];
    if (status === 'INACTIVE') {
      statements.push(db.prepare(`DELETE FROM fms_sessions WHERE user_id IN (
        SELECT id FROM fms_users WHERE organization_id = ? AND company_id = ?
          AND role != 'PLATFORM_ADMIN'
      )`).bind(auth.user.organizationId, id));
    }
    await db.batch(statements);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const result = operationErrorResponse(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}
