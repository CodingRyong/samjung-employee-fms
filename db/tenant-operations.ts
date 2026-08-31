import { validateNewPassword } from '@/app/lib/password-policy';
import { auditStatement, OperationError } from '@/db/fms-operations';
import { createPassword, ensureSimpleDatabase, getSimpleD1, type AppUser } from '@/db/simple-service';

const slugPattern = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;
const codePattern = /^[A-Z0-9_]{2,40}$/;
const loginIdPattern = /^[a-z0-9._-]{3,40}$/;

export async function listOrganizations(organizationId?: number) {
  await ensureSimpleDatabase();
  const params: unknown[] = [];
  const condition = Number.isInteger(organizationId) ? 'WHERE o.id = ?' : '';
  if (condition) params.push(organizationId);
  const rows = await getSimpleD1().prepare(`SELECT o.id, o.name, o.slug, o.status, o.timezone,
      o.created_at, o.updated_at,
      COUNT(DISTINCT c.id) AS company_count,
      COUNT(DISTINCT CASE WHEN u.role = 'EMPLOYEE' AND u.is_active = 1
        AND u.deleted_at IS NULL THEN u.id END) AS active_employee_count,
      COUNT(DISTINCT CASE WHEN u.role = 'ORG_ADMIN' AND u.is_active = 1
        AND u.deleted_at IS NULL THEN u.id END) AS admin_count
    FROM fms_organizations o
    LEFT JOIN fms_companies c ON c.organization_id = o.id
    LEFT JOIN fms_users u ON u.organization_id = o.id
    ${condition}
    GROUP BY o.id ORDER BY o.name, o.id`).bind(...params).all<Record<string, unknown>>();
  return rows.results.map((row) => ({
    id: Number(row.id), name: String(row.name), slug: String(row.slug), status: String(row.status),
    timezone: String(row.timezone), createdAt: String(row.created_at), updatedAt: String(row.updated_at),
    companyCount: Number(row.company_count), activeEmployeeCount: Number(row.active_employee_count),
    adminCount: Number(row.admin_count),
  }));
}

export type CreateOrganizationInput = {
  name: string;
  slug: string;
  timezone: string;
  companyName: string;
  adminName: string;
  adminLoginId: string;
  adminPassword: string;
  requestKey: string;
};

export async function createOrganization(platformAdmin: AppUser, raw: CreateOrganizationInput) {
  await ensureSimpleDatabase();
  const name = raw.name.trim().slice(0, 80);
  const slug = raw.slug.trim().toLowerCase().slice(0, 48);
  const timezone = raw.timezone.trim().slice(0, 50) || 'Asia/Seoul';
  const companyName = raw.companyName.trim().slice(0, 80);
  const adminName = raw.adminName.trim().slice(0, 30);
  const adminLoginId = raw.adminLoginId.trim().toLowerCase().slice(0, 40);
  const passwordIssue = validateNewPassword(raw.adminPassword, adminLoginId);
  if (!name || !slugPattern.test(slug) || !companyName || !adminName
    || !loginIdPattern.test(adminLoginId) || passwordIssue || timezone !== 'Asia/Seoul') {
    throw new OperationError(passwordIssue ?? '조직, 회사, 관리자 정보를 확인해 주세요.');
  }
  const companyCode = `ORG_${slug.replaceAll('-', '_').toUpperCase()}`.slice(0, 40);
  if (!codePattern.test(companyCode)) throw new OperationError('조직 식별자를 확인해 주세요.');
  const db = getSimpleD1();
  const duplicate = await db.prepare(`SELECT
      EXISTS(SELECT 1 FROM fms_organizations WHERE slug = ?) AS slug_exists,
      EXISTS(SELECT 1 FROM fms_companies WHERE code = ? OR name = ?) AS company_exists,
      EXISTS(SELECT 1 FROM fms_users WHERE login_id = ?) AS login_exists`)
    .bind(slug, companyCode, companyName, adminLoginId)
    .first<{ slug_exists: number; company_exists: number; login_exists: number }>();
  if (duplicate?.slug_exists) throw new OperationError('이미 사용 중인 조직 식별자입니다.', 409);
  if (duplicate?.company_exists) {
    throw new OperationError('현재 호환 정책상 회사명과 회사 코드는 서비스 전체에서 고유해야 합니다.', 409);
  }
  if (duplicate?.login_exists) throw new OperationError('이미 사용 중인 로그인 아이디입니다.', 409);

  const credentials = await createPassword(raw.adminPassword);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO fms_organizations
      (name, slug, status, timezone, created_at, updated_at)
      VALUES (?, ?, 'ACTIVE', ?, ?, ?)`)
      .bind(name, slug, timezone, now, now),
    db.prepare(`INSERT INTO fms_companies
      (organization_id, code, name, status, timezone, created_at, updated_at)
      SELECT id, ?, ?, 'ACTIVE', timezone, ?, ? FROM fms_organizations WHERE slug = ?`)
      .bind(companyCode, companyName, now, now, slug),
    db.prepare(`INSERT INTO fms_users
      (name, login_id, password_hash, password_salt, organization_id, company_id, role,
        is_active, must_change_password, created_at, updated_at)
      SELECT ?, ?, ?, ?, o.id, c.id, 'ORG_ADMIN', 1, 1, ?, ?
      FROM fms_organizations o JOIN fms_companies c ON c.organization_id = o.id
      WHERE o.slug = ? AND c.code = ?`)
      .bind(adminName, adminLoginId, credentials.hash, credentials.salt, now, now, slug, companyCode),
    db.prepare(`INSERT INTO fms_owner_company_access
      (owner_user_id, organization_id, company_id, created_at)
      SELECT u.id, u.organization_id, c.id, ? FROM fms_users u
      JOIN fms_companies c ON c.organization_id = u.organization_id
      WHERE u.login_id = ? AND c.code = ?`).bind(now, adminLoginId, companyCode),
    db.prepare(`INSERT INTO fms_audit_logs
      (organization_id, company_id, actor_user_id, target_type, target_id, action, request_key,
        before_json, after_json, reason, created_at)
      SELECT o.id, c.id, ?, 'ORGANIZATION', o.id, 'ORGANIZATION_CREATE', ?, 'null', ?,
        '신규 고객 조직 생성', ? FROM fms_organizations o
      JOIN fms_companies c ON c.organization_id = o.id AND c.code = ? WHERE o.slug = ?`)
      .bind(platformAdmin.id, `${raw.requestKey}_audit`, JSON.stringify({
        name, slug, timezone, companyName, adminName, adminLoginId, role: 'ORG_ADMIN',
      }), now, companyCode, slug),
  ]);
  const created = await db.prepare('SELECT id FROM fms_organizations WHERE slug = ?')
    .bind(slug).first<{ id: number }>();
  return Number(created?.id);
}

export async function changeOrganizationStatus(
  platformAdmin: AppUser,
  organizationId: number,
  status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED',
  reason: string,
  requestKey: string,
) {
  await ensureSimpleDatabase();
  const db = getSimpleD1();
  const organization = await db.prepare(`SELECT id, name, slug, status, timezone
    FROM fms_organizations WHERE id = ?`).bind(organizationId).first<Record<string, unknown>>();
  if (!organization) throw new OperationError('조직을 찾을 수 없습니다.', 404);
  if (organizationId === platformAdmin.organizationId && status !== 'ACTIVE') {
    throw new OperationError('현재 플랫폼 관리자 계정의 홈 조직은 정지할 수 없습니다.', 409);
  }
  const now = new Date().toISOString();
  const before = { status: String(organization.status) };
  const after = { status };
  await db.batch([
    db.prepare('UPDATE fms_organizations SET status = ?, updated_at = ? WHERE id = ?')
      .bind(status, now, organizationId),
    db.prepare(`DELETE FROM fms_sessions WHERE user_id IN (
      SELECT id FROM fms_users WHERE organization_id = ? AND role != 'PLATFORM_ADMIN'
    )`).bind(organizationId),
    auditStatement(db, {
      organizationId, companyId: null, actorUserId: platformAdmin.id,
      targetType: 'ORGANIZATION', targetId: organizationId, action: 'ORGANIZATION_STATUS_CHANGE',
      requestKey: `${requestKey}_audit`, before, after, reason, createdAt: now,
    }),
  ]);
}

export async function listMigrationIssues() {
  await ensureSimpleDatabase();
  const rows = await getSimpleD1().prepare(`SELECT table_name, record_id, issue, detected_at
    FROM fms_tenant_migration_issues ORDER BY detected_at DESC, id DESC LIMIT 200`)
    .all<Record<string, unknown>>();
  return rows.results.map((row) => ({
    tableName: String(row.table_name), recordId: Number(row.record_id),
    issue: String(row.issue), detectedAt: String(row.detected_at),
  }));
}
