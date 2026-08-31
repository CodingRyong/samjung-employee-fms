import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function source(path: string) {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const todayRoute = source('../app/api/today/route.ts');
const ownerStatusRoute = source('../app/api/owner/status/route.ts');
const ownerDashboardRoute = source('../app/api/owner/dashboard/route.ts');
const ownerHistoryRoute = source('../app/api/owner/history/route.ts');
const ownerEmployeesRoute = source('../app/api/owner/employees/route.ts');
const operations = source('../db/fms-operations.ts');

test('직원 상태 API는 payload의 직원 ID를 사용하지 않고 세션 사용자로만 처리한다', () => {
  assert.match(todayRoute, /user\.role !== 'EMPLOYEE'/);
  assert.match(todayRoute, /applyEmployeeAction\(auth\.user,/);
  assert.doesNotMatch(todayRoute, /body\?\.(?:employeeId|userId)|body\.(?:employeeId|userId)/);
  assert.match(todayRoute, /isRequestKey\(body\.requestKey\)/);
  assert.match(todayRoute, /validateMutationRequest\(request\)/);
});

test('OWNER 라우트는 모두 세션 role을 검사한다', () => {
  for (const [name, route] of [
    ['status', ownerStatusRoute],
    ['dashboard', ownerDashboardRoute],
    ['history', ownerHistoryRoute],
    ['employees', ownerEmployeesRoute],
  ] as const) {
    assert.match(route, /role !== 'OWNER'/, name);
  }
  assert.match(ownerStatusRoute, /correctEmployeeStatus\(owner,/);
  assert.match(ownerStatusRoute, /normalizeAdminReason\(body\?\.reason\)/);
  assert.match(ownerStatusRoute, /isRequestKey\(body\?\.requestKey\)/);
  assert.match(ownerStatusRoute, /validateMutationRequest\(request\)/);
});

test('OWNER 대시보드·이력·정정은 회사 권한 매핑을 통해 조회한다', () => {
  const accessJoins = operations.match(/JOIN fms_owner_company_access/g) ?? [];
  assert.ok(accessJoins.length >= 4, `company access join count: ${accessJoins.length}`);
  assert.match(operations, /a\.owner_user_id = \?/);
  assert.match(operations, /WHERE owner_user_id = \? AND company_id = \?/);
  assert.match(operations, /correctEmployeeStatus[\s\S]+JOIN fms_owner_company_access/);
  assert.match(operations, /listOwnerHistory[\s\S]+JOIN fms_owner_company_access/);
});

test('직원 계정 변경과 삭제도 권한·사유·요청키·감사기록을 적용한다', () => {
  assert.match(ownerEmployeesRoute, /assertOwnerCompanyAccess\(auth\.user\.id, companyId\)/);
  assert.match(ownerEmployeesRoute, /JOIN fms_owner_company_access/);
  assert.match(ownerEmployeesRoute, /normalizeAdminReason\(body\?\.reason\)/);
  assert.match(ownerEmployeesRoute, /isRequestKey\(body\?\.requestKey\)/);
  assert.match(ownerEmployeesRoute, /auditStatement\(db,/);
  assert.match(ownerEmployeesRoute, /PASSWORD_RESET/);
  assert.match(ownerEmployeesRoute, /ACCOUNT_STATE_CHANGE/);
  assert.match(ownerEmployeesRoute, /EMPLOYEE_DEACTIVATE\+ACCOUNT_DELETE/);
});
