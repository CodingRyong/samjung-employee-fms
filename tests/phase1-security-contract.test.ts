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
  assert.match(todayRoute, /requireEmployee\(\)/);
  assert.match(todayRoute, /applyEmployeeAction\(auth\.user,/);
  assert.doesNotMatch(todayRoute, /body\?\.(?:employeeId|userId)|body\.(?:employeeId|userId)/);
  assert.match(todayRoute, /isRequestKey\(body\.requestKey\)/);
  assert.match(todayRoute, /validateMutationRequest\(request\)/);
});

test('조직 관리자 라우트는 모두 공통 authorization layer를 사용한다', () => {
  for (const [name, route] of [
    ['status', ownerStatusRoute],
    ['dashboard', ownerDashboardRoute],
    ['history', ownerHistoryRoute],
    ['employees', ownerEmployeesRoute],
  ] as const) {
    assert.match(route, /requireOrgAdmin\(\)/, name);
  }
  assert.match(ownerStatusRoute, /correctEmployeeStatus\(auth\.user,/);
  assert.match(ownerStatusRoute, /normalizeAdminReason\(body\?\.reason\)/);
  assert.match(ownerStatusRoute, /isRequestKey\(body\?\.requestKey\)/);
  assert.match(ownerStatusRoute, /validateMutationRequest\(request\)/);
});

test('대시보드·이력·정정은 query 단계부터 organization으로 격리한다', () => {
  const scopes = operations.match(/organization_id = \?/g) ?? [];
  assert.ok(scopes.length >= 12, `organization scope count: ${scopes.length}`);
  assert.match(operations, /correctEmployeeStatus[\s\S]+u\.organization_id = \?/);
  assert.match(operations, /listOwnerHistory[\s\S]+h\.organization_id = \?/);
  assert.match(operations, /ownerCompanyAccess[\s\S]+c\.organization_id = \?/);
});

test('직원 계정 변경과 삭제도 권한·사유·요청키·감사기록을 적용한다', () => {
  assert.match(ownerEmployeesRoute, /assertOwnerCompanyAccess\(auth\.user, companyId\)/);
  assert.match(ownerEmployeesRoute, /WHERE u\.organization_id = \?/);
  assert.match(ownerEmployeesRoute, /normalizeAdminReason\(body\?\.reason\)/);
  assert.match(ownerEmployeesRoute, /isRequestKey\(body\?\.requestKey\)/);
  assert.match(ownerEmployeesRoute, /auditStatement\(db,/);
  assert.match(ownerEmployeesRoute, /PASSWORD_RESET/);
  assert.match(ownerEmployeesRoute, /ACCOUNT_STATE_CHANGE/);
  assert.match(ownerEmployeesRoute, /EMPLOYEE_DEACTIVATE\+ACCOUNT_DELETE/);
});
