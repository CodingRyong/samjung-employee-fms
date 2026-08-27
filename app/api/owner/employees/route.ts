import { NextResponse } from 'next/server';
import { validateNewPassword } from '@/app/lib/password-policy';
import { validateMutationRequest } from '@/app/lib/request-security';
import { getCurrentAppUser } from '@/app/lib/session';
import { createPassword, ensureSimpleDatabase, getSimpleD1 } from '@/db/simple-service';

const loginIdPattern = /^[a-z0-9._-]{3,40}$/;

async function ownerOrResponse() {
  const user = await getCurrentAppUser();
  if (!user) return { response: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };
  if (user.role !== 'OWNER') return { response: NextResponse.json({ error: 'OWNER 권한이 필요합니다.' }, { status: 403 }) };
  if (user.mustChangePassword) return { response: NextResponse.json({ error: '비밀번호를 먼저 변경해 주세요.' }, { status: 403 }) };
  return { user };
}

function requestIssueResponse(request: Request) {
  const issue = validateMutationRequest(request);
  return issue ? NextResponse.json({ error: issue.error }, { status: issue.status }) : null;
}

export async function GET() {
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  await ensureSimpleDatabase();
  const [userRows, companyRows] = await Promise.all([
    getSimpleD1().prepare(`SELECT u.id, u.name, u.login_id, u.company_id, u.is_active,
      u.must_change_password, c.name AS company_name
      FROM fms_users u JOIN fms_companies c ON c.id = u.company_id
      WHERE u.role = 'EMPLOYEE' AND u.deleted_at IS NULL
      ORDER BY u.is_active DESC, c.id, u.name`).all<Record<string, unknown>>(),
    getSimpleD1().prepare('SELECT id, code, name FROM fms_companies ORDER BY id').all<Record<string, unknown>>(),
  ]);
  return NextResponse.json({
    employees: userRows.results.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      loginId: String(row.login_id),
      companyId: Number(row.company_id),
      companyName: String(row.company_name),
      isActive: Boolean(row.is_active),
      mustChangePassword: Boolean(row.must_change_password),
    })),
    companies: companyRows.results.map((row) => ({
      id: Number(row.id), code: String(row.code), name: String(row.name),
    })),
  });
}

export async function POST(request: Request) {
  const issueResponse = requestIssueResponse(request);
  if (issueResponse) return issueResponse;
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null) as {
    name?: string; loginId?: string; password?: string; companyId?: number; isActive?: boolean;
  } | null;
  const name = body?.name?.trim().slice(0, 30) ?? '';
  const loginId = body?.loginId?.trim().toLowerCase().slice(0, 40) ?? '';
  const companyId = Number(body?.companyId);
  const password = body?.password ?? '';
  const passwordIssue = validateNewPassword(password, loginId);
  if (!name || !loginIdPattern.test(loginId) || ![1, 2, 3].includes(companyId) || passwordIssue) {
    return NextResponse.json({ error: passwordIssue ?? '이름, 아이디, 초기 비밀번호, 회사를 확인해 주세요.' }, { status: 400 });
  }

  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const exists = await db.prepare('SELECT id FROM fms_users WHERE login_id = ?').bind(loginId).first();
  if (exists) return NextResponse.json({ error: '이미 사용 중인 로그인 아이디입니다.' }, { status: 409 });
  const credentials = await createPassword(password);
  const now = new Date().toISOString();
  const result = await db.prepare(`INSERT INTO fms_users
    (name, login_id, password_hash, password_salt, company_id, role, is_active,
      must_change_password, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'EMPLOYEE', ?, 1, ?, ?)`)
    .bind(name, loginId, credentials.hash, credentials.salt, companyId, body?.isActive === false ? 0 : 1, now, now).run();
  return NextResponse.json({ id: result.meta.last_row_id }, { status: 201 });
}

export async function PATCH(request: Request) {
  const issueResponse = requestIssueResponse(request);
  if (issueResponse) return issueResponse;
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null) as {
    id?: number; name?: string; loginId?: string; password?: string; companyId?: number; isActive?: boolean;
  } | null;
  const id = Number(body?.id);
  const name = body?.name?.trim().slice(0, 30) ?? '';
  const loginId = body?.loginId?.trim().toLowerCase().slice(0, 40) ?? '';
  const companyId = Number(body?.companyId);
  const password = body?.password ?? '';
  if (!Number.isInteger(id) || !name || !loginIdPattern.test(loginId) || ![1, 2, 3].includes(companyId)) {
    return NextResponse.json({ error: '직원 정보를 확인해 주세요.' }, { status: 400 });
  }
  if (password) {
    const passwordIssue = validateNewPassword(password, loginId);
    if (passwordIssue) return NextResponse.json({ error: passwordIssue }, { status: 400 });
  }

  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const employee = await db.prepare("SELECT id FROM fms_users WHERE id = ? AND role = 'EMPLOYEE' AND deleted_at IS NULL")
    .bind(id).first();
  if (!employee) return NextResponse.json({ error: '직원을 찾지 못했습니다.' }, { status: 404 });
  const duplicate = await db.prepare('SELECT id FROM fms_users WHERE login_id = ? AND id != ?').bind(loginId, id).first();
  if (duplicate) return NextResponse.json({ error: '이미 사용 중인 로그인 아이디입니다.' }, { status: 409 });

  const now = new Date().toISOString();
  const isActive = body?.isActive === false ? 0 : 1;
  const statements: D1PreparedStatement[] = [];
  if (password) {
    const credentials = await createPassword(password);
    statements.push(db.prepare(`UPDATE fms_users SET name = ?, login_id = ?, password_hash = ?, password_salt = ?,
      company_id = ?, is_active = ?, must_change_password = 1, updated_at = ?
      WHERE id = ? AND role = 'EMPLOYEE'`)
      .bind(name, loginId, credentials.hash, credentials.salt, companyId, isActive, now, id));
  } else {
    statements.push(db.prepare(`UPDATE fms_users SET name = ?, login_id = ?, company_id = ?, is_active = ?, updated_at = ?
      WHERE id = ? AND role = 'EMPLOYEE'`).bind(name, loginId, companyId, isActive, now, id));
  }
  if (password || !isActive) statements.push(db.prepare('DELETE FROM fms_sessions WHERE user_id = ?').bind(id));
  await db.batch(statements);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const issueResponse = requestIssueResponse(request);
  if (issueResponse) return issueResponse;
  const auth = await ownerOrResponse();
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null) as { id?: number } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: '삭제할 직원을 확인해 주세요.' }, { status: 400 });
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const employee = await db.prepare("SELECT id, name FROM fms_users WHERE id = ? AND role = 'EMPLOYEE' AND deleted_at IS NULL")
    .bind(id).first<{ id: number; name: string }>();
  if (!employee) return NextResponse.json({ error: '직원을 찾지 못했습니다.' }, { status: 404 });
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('DELETE FROM fms_sessions WHERE user_id = ?').bind(id),
    db.prepare('UPDATE fms_users SET is_active = 0, deleted_at = ?, login_id = ?, updated_at = ? WHERE id = ?')
      .bind(now, `deleted_${id}_${Date.now()}`, now, id),
  ]);
  return NextResponse.json({ ok: true, name: employee.name });
}
