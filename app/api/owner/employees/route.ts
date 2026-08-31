import { NextResponse } from 'next/server';
import { requireOrgAdmin } from '@/app/lib/authorization';
import { isRequestKey, normalizeAdminReason } from '@/app/lib/fms-domain';
import { enforceMutationRateLimit } from '@/app/lib/mutation-rate-limit';
import { validateNewPassword } from '@/app/lib/password-policy';
import { validateMutationRequest } from '@/app/lib/request-security';
import {
  assertOwnerCompanyAccess,
  auditStatement,
  operationErrorResponse,
  ownerCompanyAccess,
} from '@/db/fms-operations';
import { createPassword, ensureSimpleDatabase, getSimpleD1 } from '@/db/simple-service';

const loginIdPattern = /^[a-z0-9._-]{3,40}$/;

async function ownerOrResponse() {
  return requireOrgAdmin();
}

function requestIssueResponse(request: Request) {
  const issue = validateMutationRequest(request);
  return issue ? NextResponse.json({ error: issue.error }, { status: issue.status }) : null;
}

function safeEmployee(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    name: String(row.name),
    loginId: String(row.login_id),
    companyId: Number(row.company_id),
    companyName: row.company_name ? String(row.company_name) : undefined,
    isActive: Boolean(row.is_active),
    mustChangePassword: Boolean(row.must_change_password),
  };
}

async function handledAudit(
  db: D1Database,
  organizationId: number,
  actorId: number,
  requestKey: string,
  targetId?: number,
) {
  const row = await db.prepare(`SELECT actor_user_id, target_id FROM fms_audit_logs
    WHERE organization_id = ? AND request_key = ?`)
    .bind(organizationId, `${requestKey}_audit`).first<{ actor_user_id: number; target_id: number }>();
  if (!row) return false;
  if (Number(row.actor_user_id) !== actorId || (targetId && Number(row.target_id) !== targetId)) {
    throw new Error('AUDIT_REQUEST_KEY_CONFLICT');
  }
  return true;
}

export async function GET(request: Request) {
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const searchParams = new URL(request.url).searchParams;
  const search = searchParams.get('search')?.trim().slice(0, 50) ?? '';
  const companyId = /^\d+$/.test(searchParams.get('company') ?? '')
    ? Number(searchParams.get('company')) : null;
  const activeOnly = searchParams.get('active') === '1';
  const requestedPage = /^\d+$/.test(searchParams.get('page') ?? '')
    ? Number(searchParams.get('page')) : 1;
  const requestedPageSizeValue = searchParams.get('pageSize') ?? searchParams.get('limit');
  const requestedPageSize = /^\d+$/.test(requestedPageSizeValue ?? '')
    ? Number(requestedPageSizeValue) : 30;
  const pageSize = Math.min(50, Math.max(1, requestedPageSize));
  const conditions = ["u.organization_id = ?", "u.role = 'EMPLOYEE'", 'u.deleted_at IS NULL'];
  const params: unknown[] = [auth.user.organizationId];
  if (companyId != null) { conditions.push('u.company_id = ?'); params.push(companyId); }
  if (activeOnly) conditions.push('u.is_active = 1');
  if (search) {
    conditions.push('(u.name LIKE ? OR u.login_id LIKE ?)');
    params.push(`%${search}%`, `%${search.toLowerCase()}%`);
  }
  const [countRow, companies, companyCountRows] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS total
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
        AND c.organization_id = u.organization_id
      WHERE ${conditions.join(' AND ')}`).bind(...params).first<{ total: number }>(),
    ownerCompanyAccess(auth.user, true),
    db.prepare(`SELECT c.id AS company_id, COUNT(u.id) AS total,
        COALESCE(SUM(CASE WHEN u.is_active = 1 THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN u.is_active = 0 THEN 1 ELSE 0 END), 0) AS inactive
      FROM fms_companies c
      LEFT JOIN fms_users u ON u.company_id = c.id AND u.organization_id = c.organization_id
        AND u.role = 'EMPLOYEE' AND u.deleted_at IS NULL
      WHERE c.organization_id = ?
      GROUP BY c.id ORDER BY c.name, c.id`)
      .bind(auth.user.organizationId).all<Record<string, unknown>>(),
  ]);
  const total = Number(countRow?.total ?? 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  const userRows = await db.prepare(`SELECT u.id, u.name, u.login_id, u.company_id, u.is_active,
      u.must_change_password, c.name AS company_name
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
        AND c.organization_id = u.organization_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY u.is_active DESC, c.id, u.name, u.id LIMIT ? OFFSET ?`)
    .bind(...params, pageSize, (page - 1) * pageSize).all<Record<string, unknown>>();
  return NextResponse.json({
    employees: userRows.results.map(safeEmployee),
    companies,
    companyCounts: companyCountRows.results.map((row) => ({
      companyId: Number(row.company_id),
      total: Number(row.total),
      active: Number(row.active),
      inactive: Number(row.inactive),
    })),
    pagination: { page, pageSize, total, pageCount },
  });
}

export async function POST(request: Request) {
  const issueResponse = requestIssueResponse(request);
  if (issueResponse) return issueResponse;
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:directory');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as {
    name?: string; loginId?: string; password?: string; companyId?: number;
    isActive?: boolean; requestKey?: unknown;
  } | null;
  const name = body?.name?.trim().slice(0, 30) ?? '';
  const loginId = body?.loginId?.trim().toLowerCase().slice(0, 40) ?? '';
  const companyId = Number(body?.companyId);
  const password = body?.password ?? '';
  const passwordIssue = validateNewPassword(password, loginId);
  if (!name || !loginIdPattern.test(loginId) || !Number.isInteger(companyId)
    || passwordIssue || !isRequestKey(body?.requestKey)) {
    return NextResponse.json({ error: passwordIssue ?? '이름, 아이디, 초기 비밀번호, 회사를 확인해 주세요.' }, { status: 400 });
  }

  try {
    await assertOwnerCompanyAccess(auth.user, companyId);
    const db = getSimpleD1();
    const exists = await db.prepare('SELECT id FROM fms_users WHERE login_id = ?').bind(loginId).first();
    if (exists) return NextResponse.json({ error: '이미 사용 중인 로그인 아이디입니다.' }, { status: 409 });
    const credentials = await createPassword(password);
    const now = new Date().toISOString();
    const after = { name, loginId, companyId, isActive: body?.isActive !== false, mustChangePassword: true };
    await db.batch([
      db.prepare(`INSERT INTO fms_users
        (name, login_id, password_hash, password_salt, organization_id, company_id, role, is_active,
          must_change_password, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'EMPLOYEE', ?, 1, ?, ?)`)
        .bind(name, loginId, credentials.hash, credentials.salt, auth.user.organizationId, companyId,
          body?.isActive === false ? 0 : 1, now, now),
      db.prepare(`INSERT INTO fms_audit_logs
        (organization_id, company_id, actor_user_id, target_type, target_id, action, request_key,
          before_json, after_json, reason, created_at)
        SELECT ?, ?, ?, 'EMPLOYEE_ACCOUNT', u.id, 'EMPLOYEE_CREATE', ?, 'null', ?, '신규 직원 등록', ?
        FROM fms_users u WHERE u.organization_id = ? AND u.login_id = ?`)
        .bind(auth.user.organizationId, companyId, auth.user.id, `${body.requestKey}_audit`,
          JSON.stringify(after), now, auth.user.organizationId, loginId),
    ]);
    const created = await db.prepare('SELECT id FROM fms_users WHERE login_id = ?').bind(loginId)
      .first<{ id: number }>();
    return NextResponse.json({ id: Number(created?.id) }, { status: 201 });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}

export async function PATCH(request: Request) {
  const issueResponse = requestIssueResponse(request);
  if (issueResponse) return issueResponse;
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:directory');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as {
    id?: number; name?: string; loginId?: string; password?: string; companyId?: number;
    isActive?: boolean; reason?: unknown; requestKey?: unknown;
  } | null;
  const id = Number(body?.id);
  const name = body?.name?.trim().slice(0, 30) ?? '';
  const loginId = body?.loginId?.trim().toLowerCase().slice(0, 40) ?? '';
  const companyId = Number(body?.companyId);
  const password = body?.password ?? '';
  const reason = normalizeAdminReason(body?.reason);
  if (!Number.isInteger(id) || !name || !loginIdPattern.test(loginId)
    || !Number.isInteger(companyId) || !reason || !isRequestKey(body?.requestKey)) {
    return NextResponse.json({ error: !reason ? '수정 사유를 2자 이상 입력해 주세요.' : '직원 정보를 확인해 주세요.' }, { status: 400 });
  }
  if (password) {
    const passwordIssue = validateNewPassword(password, loginId);
    if (passwordIssue) return NextResponse.json({ error: passwordIssue }, { status: 400 });
  }

  try {
    await ensureSimpleDatabase();
    const db = getSimpleD1();
    if (await handledAudit(db, auth.user.organizationId, auth.user.id, body.requestKey, id)) {
      return NextResponse.json({ ok: true });
    }
    const employee = await db.prepare(`SELECT u.id, u.name, u.login_id, u.company_id, u.is_active,
      u.must_change_password, c.name AS company_name
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
        AND c.organization_id = u.organization_id
      WHERE u.organization_id = ? AND u.id = ? AND u.role = 'EMPLOYEE' AND u.deleted_at IS NULL`)
      .bind(auth.user.organizationId, id).first<Record<string, unknown>>();
    if (!employee) return NextResponse.json({ error: '직원을 찾지 못했거나 관리 권한이 없습니다.' }, { status: 404 });
    await assertOwnerCompanyAccess(auth.user, companyId);
    const duplicate = await db.prepare('SELECT id FROM fms_users WHERE login_id = ? AND id != ?')
      .bind(loginId, id).first();
    if (duplicate) return NextResponse.json({ error: '이미 사용 중인 로그인 아이디입니다.' }, { status: 409 });

    const now = new Date().toISOString();
    const isActive = body?.isActive === false ? 0 : 1;
    const before = safeEmployee(employee);
    const after = { id, name, loginId, companyId, isActive: Boolean(isActive),
      mustChangePassword: password ? true : before.mustChangePassword, passwordReset: Boolean(password) };
    const stateChanged = before.isActive !== Boolean(isActive);
    const companyChanged = before.companyId !== companyId;
    const actions = [password ? 'PASSWORD_RESET' : '', stateChanged ? 'ACCOUNT_STATE_CHANGE' : '',
      companyChanged ? 'COMPANY_TRANSFER' : '', 'EMPLOYEE_UPDATE'].filter(Boolean).join('+');
    const statements: D1PreparedStatement[] = [];
    if (password) {
      const credentials = await createPassword(password);
      statements.push(db.prepare(`UPDATE fms_users SET name = ?, login_id = ?, password_hash = ?, password_salt = ?,
        company_id = ?, is_active = ?, must_change_password = 1, updated_at = ?
        WHERE organization_id = ? AND id = ? AND role = 'EMPLOYEE'`)
        .bind(name, loginId, credentials.hash, credentials.salt, companyId, isActive,
          now, auth.user.organizationId, id));
    } else {
      statements.push(db.prepare(`UPDATE fms_users SET name = ?, login_id = ?, company_id = ?, is_active = ?, updated_at = ?
        WHERE organization_id = ? AND id = ? AND role = 'EMPLOYEE'`)
        .bind(name, loginId, companyId, isActive, now, auth.user.organizationId, id));
    }
    if (password || !isActive) statements.push(db.prepare('DELETE FROM fms_sessions WHERE user_id = ?').bind(id));
    statements.push(auditStatement(db, {
      organizationId: auth.user.organizationId, companyId, actorUserId: auth.user.id,
      targetType: 'EMPLOYEE_ACCOUNT', targetId: id,
      action: actions, requestKey: `${body.requestKey}_audit`, before, after, reason, createdAt: now,
    }));
    await db.batch(statements);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}

export async function DELETE(request: Request) {
  const issueResponse = requestIssueResponse(request);
  if (issueResponse) return issueResponse;
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  const limited = await enforceMutationRateLimit(auth.user, 'admin:directory');
  if (limited) return limited;
  const body = await request.json().catch(() => null) as {
    id?: number; reason?: unknown; requestKey?: unknown;
  } | null;
  const id = Number(body?.id);
  const reason = normalizeAdminReason(body?.reason);
  if (!Number.isInteger(id) || !reason || !isRequestKey(body?.requestKey)) {
    return NextResponse.json({ error: !reason ? '삭제 사유를 2자 이상 입력해 주세요.' : '삭제할 직원을 확인해 주세요.' }, { status: 400 });
  }
  try {
    await ensureSimpleDatabase();
    const db = getSimpleD1();
    if (await handledAudit(db, auth.user.organizationId, auth.user.id, body.requestKey, id)) {
      return NextResponse.json({ ok: true });
    }
    const employee = await db.prepare(`SELECT u.id, u.name, u.login_id, u.company_id, u.is_active,
      u.must_change_password, c.name AS company_name
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
        AND c.organization_id = u.organization_id
      WHERE u.organization_id = ? AND u.id = ? AND u.role = 'EMPLOYEE' AND u.deleted_at IS NULL`)
      .bind(auth.user.organizationId, id).first<Record<string, unknown>>();
    if (!employee) return NextResponse.json({ error: '직원을 찾지 못했거나 관리 권한이 없습니다.' }, { status: 404 });
    const now = new Date().toISOString();
    const before = safeEmployee(employee);
    const after = { ...before, isActive: false, deleted: true, loginId: null };
    await db.batch([
      db.prepare('DELETE FROM fms_sessions WHERE user_id = ?').bind(id),
      db.prepare(`UPDATE fms_users SET is_active = 0, deleted_at = ?, login_id = ?, updated_at = ?
        WHERE organization_id = ? AND id = ?`)
        .bind(now, `deleted_${id}_${crypto.randomUUID()}`, now, auth.user.organizationId, id),
      auditStatement(db, {
        organizationId: auth.user.organizationId, companyId: Number(employee.company_id), actorUserId: auth.user.id,
        targetType: 'EMPLOYEE_ACCOUNT', targetId: id, action: 'EMPLOYEE_DEACTIVATE+ACCOUNT_DELETE',
        requestKey: `${body.requestKey}_audit`, before, after, reason, createdAt: now,
      }),
    ]);
    return NextResponse.json({ ok: true, name: String(employee.name) });
  } catch (error) {
    const issue = operationErrorResponse(error);
    return NextResponse.json({ error: issue.error }, { status: issue.status });
  }
}
