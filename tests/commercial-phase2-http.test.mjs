import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Miniflare } from 'miniflare';

const ORIGIN = 'http://localhost';

function builtServerModules() {
  const root = path.resolve('dist/server');
  const modules = readdirSync(root, { recursive: true })
    .filter((file) => typeof file === 'string' && file.endsWith('.js'))
    .map((file) => ({ type: 'ESModule', path: path.join(root, file) }));
  const mainIndex = modules.findIndex((item) => item.path === path.join(root, 'index.js'));
  assert.notEqual(mainIndex, -1, 'production build entrypoint is required');
  const [main] = modules.splice(mainIndex, 1);
  return [main, ...modules];
}

function sessionCookie(response) {
  const header = response.headers.get('set-cookie');
  assert.ok(header, 'authenticated response must set a session cookie');
  return header.split(';', 1)[0];
}

async function jsonRequest(mf, pathname, { body, cookie, method = 'GET' } = {}) {
  const headers = new Headers({ accept: 'application/json' });
  if (cookie) headers.set('cookie', cookie);
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
    headers.set('origin', ORIGIN);
    headers.set('sec-fetch-site', 'same-origin');
  }
  const response = await mf.dispatchFetch(`${ORIGIN}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await response.text();
  let json = null;
  if (text) {
    try { json = JSON.parse(text); } catch { /* keep raw response for assertion messages */ }
  }
  return { response, status: response.status, json, text };
}

async function pageRequest(mf, pathname, cookie) {
  return mf.dispatchFetch(`${ORIGIN}${pathname}`, {
    headers: { accept: 'text/html', cookie },
    redirect: 'manual',
  });
}

async function login(mf, loginId, password, redirectTo) {
  const result = await jsonRequest(mf, '/api/auth/login', {
    method: 'POST', body: { loginId, password },
  });
  assert.equal(result.status, 200, result.text);
  assert.equal(result.json?.redirectTo, redirectTo);
  const setCookie = result.response.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=strict/i);
  assert.match(setCookie, /Secure/i);
  assert.match(setCookie, /Path=\//i);
  return sessionCookie(result.response);
}

async function changePassword(mf, cookie, currentPassword, newPassword, redirectTo) {
  const result = await jsonRequest(mf, '/api/auth/change-password', {
    cookie, method: 'POST', body: { currentPassword, newPassword },
  });
  assert.equal(result.status, 200, result.text);
  assert.equal(result.json?.redirectTo, redirectTo);
  return sessionCookie(result.response);
}

async function createOrganization(mf, ownerCookie, input) {
  return jsonRequest(mf, '/api/platform/organizations', {
    cookie: ownerCookie,
    method: 'POST',
    body: { timezone: 'Asia/Seoul', ...input },
  });
}

async function createEmployee(mf, adminCookie, input) {
  return jsonRequest(mf, '/api/owner/employees', {
    cookie: adminCookie, method: 'POST', body: { isActive: true, ...input },
  });
}

test('Commercial Phase 2 HTTP/session tenant isolation and Phase 1 regression', async () => {
  const mf = new Miniflare({
    modules: builtServerModules(),
    compatibilityDate: '2026-05-15',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: 'phase2-http-integration' },
    bindings: { FMS_OWNER_PASSWORD: 'OwnerTest1234' },
  });

  try {
    assert.equal((await jsonRequest(mf, '/api/owner/employees')).status, 401);
    assert.equal((await jsonRequest(mf, '/api/owner/employees', {
      cookie: 'samjung_fms_session=forged-session-token',
    })).status, 401);
    const ownerCookie = await login(mf, 'owner', 'OwnerTest1234', '/platform');

    const tenantARequest = {
      name: 'TENANT_A', slug: 'tenant-a', companyName: 'Company A1',
      adminName: 'Admin A', adminLoginId: 'admin_a_http', adminPassword: 'AdminA12345',
      requestKey: 'create_tenant_a_0001',
    };
    const tenantBRequest = {
      name: 'TENANT_B', slug: 'tenant-b', companyName: 'Company B1',
      adminName: 'Admin B', adminLoginId: 'admin_b_http', adminPassword: 'AdminB12345',
      requestKey: 'create_tenant_b_0001',
    };
    const tenantA = await createOrganization(mf, ownerCookie, tenantARequest);
    const tenantB = await createOrganization(mf, ownerCookie, tenantBRequest);
    assert.equal(tenantA.status, 201, tenantA.text);
    assert.equal(tenantB.status, 201, tenantB.text);
    const tenantAId = Number(tenantA.json?.id);
    const tenantBId = Number(tenantB.json?.id);
    assert.ok(tenantAId > 1 && tenantBId > tenantAId);

    // The final audit insert collides. D1 batch must roll back organization/company/admin creation.
    const rolledBack = await createOrganization(mf, ownerCookie, {
      name: 'TENANT_C_ROLLBACK', slug: 'tenant-c-rollback', companyName: 'Company C Rollback',
      adminName: 'Admin C', adminLoginId: 'admin_c_http', adminPassword: 'AdminC12345',
      requestKey: tenantARequest.requestKey,
    });
    assert.notEqual(rolledBack.status, 201);
    const platformList = await jsonRequest(mf, '/api/platform/organizations', { cookie: ownerCookie });
    assert.equal(platformList.status, 200, platformList.text);
    assert.equal(platformList.json.organizations.some((item) => item.slug === 'tenant-c-rollback'), false);

    const adminAInitialCookie = await login(mf, 'admin_a_http', 'AdminA12345', '/change-password');
    let adminACookie = adminAInitialCookie;
    adminACookie = await changePassword(
      mf, adminACookie, 'AdminA12345', 'AdminANew12345', '/owner',
    );
    assert.equal((await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminAInitialCookie,
    })).status, 401);
    const adminBInitialCookie = await login(mf, 'admin_b_http', 'AdminB12345', '/change-password');
    let adminBCookie = adminBInitialCookie;
    adminBCookie = await changePassword(
      mf, adminBCookie, 'AdminB12345', 'AdminBNew12345', '/owner',
    );
    assert.equal((await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminBInitialCookie,
    })).status, 401);

    const adminAEmployeesBefore = await jsonRequest(mf, '/api/owner/employees', { cookie: adminACookie });
    const adminBEmployeesBefore = await jsonRequest(mf, '/api/owner/employees', { cookie: adminBCookie });
    assert.equal(adminAEmployeesBefore.status, 200, adminAEmployeesBefore.text);
    assert.equal(adminBEmployeesBefore.status, 200, adminBEmployeesBefore.text);
    assert.deepEqual(adminAEmployeesBefore.json.companies.map((item) => item.name), ['Company A1']);
    assert.deepEqual(adminBEmployeesBefore.json.companies.map((item) => item.name), ['Company B1']);
    const companyA1 = Number(adminAEmployeesBefore.json.companies[0].id);
    const companyB1 = Number(adminBEmployeesBefore.json.companies[0].id);

    const employeeA = await createEmployee(mf, adminACookie, {
      name: 'Employee A', loginId: 'employee_a_http', password: 'EmployeeA12345', companyId: companyA1,
      requestKey: 'create_employee_a_01',
    });
    const employeeALeave = await createEmployee(mf, adminACookie, {
      name: 'Employee A Leave', loginId: 'employee_a_leave', password: 'EmployeeL12345', companyId: companyA1,
      requestKey: 'create_employee_l_01',
    });
    const employeeB = await createEmployee(mf, adminBCookie, {
      name: 'Employee B', loginId: 'employee_b_http', password: 'EmployeeB12345', companyId: companyB1,
      requestKey: 'create_employee_b_01',
    });
    const employeeBLeave = await createEmployee(mf, adminBCookie, {
      name: 'Employee B Leave', loginId: 'employee_b_leave', password: 'EmployeeBL12345', companyId: companyB1,
      requestKey: 'create_employee_bl_01',
    });
    assert.equal(employeeA.status, 201, employeeA.text);
    assert.equal(employeeALeave.status, 201, employeeALeave.text);
    assert.equal(employeeB.status, 201, employeeB.text);
    assert.equal(employeeBLeave.status, 201, employeeBLeave.text);
    const employeeAId = Number(employeeA.json.id);
    const employeeALeaveId = Number(employeeALeave.json.id);
    const employeeBId = Number(employeeB.json.id);
    const employeeBLeaveId = Number(employeeBLeave.json.id);

    const crossCompanyCreate = await createEmployee(mf, adminACookie, {
      name: 'Cross Tenant', loginId: 'cross_tenant_http', password: 'CrossTenant12345', companyId: companyB1,
      requestKey: 'cross_company_create1',
    });
    assert.equal(crossCompanyCreate.status, 403, crossCompanyCreate.text);

    const crossEmployeePatch = await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminACookie, method: 'PATCH', body: {
        id: employeeBId, name: 'Hacked B', loginId: 'employee_b_http', companyId: companyA1,
        isActive: true, reason: '교차 조직 변조 시도', requestKey: 'cross_employee_patch1',
      },
    });
    assert.equal(crossEmployeePatch.status, 404, crossEmployeePatch.text);
    const crossStatus = await jsonRequest(mf, '/api/owner/status', {
      cookie: adminACookie, method: 'POST', body: {
        employeeId: employeeBId, status: 'LEAVE', reason: '교차 휴가 변조 시도',
        requestKey: 'cross_status_leave_01',
      },
    });
    assert.equal(crossStatus.status, 404, crossStatus.text);
    const crossEmployeeDelete = await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminACookie, method: 'DELETE', body: {
        id: employeeBId, reason: '교차 직원 삭제 시도', requestKey: 'cross_employee_delete1',
      },
    });
    assert.equal(crossEmployeeDelete.status, 404, crossEmployeeDelete.text);

    const aEmployeeList = await jsonRequest(mf, '/api/owner/employees', { cookie: adminACookie });
    const bEmployeeList = await jsonRequest(mf, '/api/owner/employees', { cookie: adminBCookie });
    assert.deepEqual(aEmployeeList.json.employees.map((item) => item.name).sort(), ['Employee A', 'Employee A Leave']);
    assert.deepEqual(bEmployeeList.json.employees.map((item) => item.name).sort(), ['Employee B', 'Employee B Leave']);
    assert.equal(bEmployeeList.json.employees.some((item) => item.id === employeeBId), true);

    const adminAPlatformApi = await jsonRequest(mf, '/api/platform/organizations', { cookie: adminACookie });
    assert.equal(adminAPlatformApi.status, 403);
    const adminATodayApi = await jsonRequest(mf, '/api/today', { cookie: adminACookie });
    assert.equal(adminATodayApi.status, 403);

    let employeeACookie = await login(mf, 'employee_a_http', 'EmployeeA12345', '/change-password');
    employeeACookie = await changePassword(
      mf, employeeACookie, 'EmployeeA12345', 'EmployeeANew12345', '/today',
    );
    let employeeALeaveCookie = await login(mf, 'employee_a_leave', 'EmployeeL12345', '/change-password');
    employeeALeaveCookie = await changePassword(
      mf, employeeALeaveCookie, 'EmployeeL12345', 'EmployeeLNew12345', '/today',
    );
    let employeeBCookie = await login(mf, 'employee_b_http', 'EmployeeB12345', '/change-password');
    employeeBCookie = await changePassword(
      mf, employeeBCookie, 'EmployeeB12345', 'EmployeeBNew12345', '/today',
    );
    let employeeBLeaveCookie = await login(mf, 'employee_b_leave', 'EmployeeBL12345', '/change-password');
    employeeBLeaveCookie = await changePassword(
      mf, employeeBLeaveCookie, 'EmployeeBL12345', 'EmployeeBLNew12345', '/today',
    );

    const employeeOwnerApi = await jsonRequest(mf, '/api/owner/employees', { cookie: employeeACookie });
    const employeePlatformApi = await jsonRequest(mf, '/api/platform/organizations', { cookie: employeeACookie });
    assert.equal(employeeOwnerApi.status, 403);
    assert.equal(employeePlatformApi.status, 403);

    // Extra tenant identifiers are deliberately ignored; the session employee is the source of truth.
    const actions = [
      { action: 'CLOCK_IN', requestKey: 'employee_a_clockin_1' },
      { action: 'OUTSIDE_START', siteName: 'A 현장', expectedEndTime: '18:30', requestKey: 'employee_a_outside1' },
      { action: 'OUTSIDE_END', requestKey: 'employee_a_out_end1' },
      { action: 'CLOCK_OUT', requestKey: 'employee_a_clockout1' },
    ];
    for (const action of actions) {
      const result = await jsonRequest(mf, '/api/today', {
        cookie: employeeACookie, method: 'POST', body: {
          ...action,
          organizationId: tenantBId,
          companyId: companyB1,
          employeeId: employeeBId,
          userId: employeeBId,
        },
      });
      assert.equal(result.status, 200, `${action.action}: ${result.text}`);
    }
    const leaveResult = await jsonRequest(mf, '/api/today', {
      cookie: employeeALeaveCookie, method: 'POST', body: {
        action: 'LEAVE_FULL_DAY', requestKey: 'employee_a_leave_day1',
        organizationId: tenantBId, companyId: companyB1, employeeId: employeeBId, userId: employeeBId,
      },
    });
    assert.equal(leaveResult.status, 200, leaveResult.text);
    const employeeBClockIn = await jsonRequest(mf, '/api/today', {
      cookie: employeeBCookie, method: 'POST', body: {
        action: 'CLOCK_IN', requestKey: 'employee_b_clockin_1',
      },
    });
    const employeeBLeaveResult = await jsonRequest(mf, '/api/today', {
      cookie: employeeBLeaveCookie, method: 'POST', body: {
        action: 'LEAVE_FULL_DAY', requestKey: 'employee_b_leave_day1',
      },
    });
    assert.equal(employeeBClockIn.status, 200, employeeBClockIn.text);
    assert.equal(employeeBLeaveResult.status, 200, employeeBLeaveResult.text);

    const correction = await jsonRequest(mf, '/api/owner/status', {
      cookie: adminACookie, method: 'POST', body: {
        employeeId: employeeAId, status: 'UNREGISTERED', reason: '통합 테스트 관리자 정정',
        requestKey: 'employee_a_correction1',
      },
    });
    assert.equal(correction.status, 200, correction.text);

    const dashboardA = await jsonRequest(mf, '/api/owner/dashboard', { cookie: adminACookie });
    const dashboardB = await jsonRequest(mf, '/api/owner/dashboard', { cookie: adminBCookie });
    assert.equal(dashboardA.json.organization.id, tenantAId);
    assert.equal(dashboardB.json.organization.id, tenantBId);
    assert.equal(dashboardA.json.companies.some((item) => item.id === companyB1), false);
    assert.equal(dashboardB.json.companies.some((item) => item.id === companyA1), false);
    assert.deepEqual(dashboardA.json.employees.map((item) => item.id).sort((a, b) => a - b),
      [employeeAId, employeeALeaveId].sort((a, b) => a - b));
    assert.deepEqual(dashboardB.json.employees.map((item) => item.id).sort((a, b) => a - b),
      [employeeBId, employeeBLeaveId].sort((a, b) => a - b));
    assert.equal(dashboardA.json.employees.find((item) => item.id === employeeAId).status, 'UNREGISTERED');
    assert.equal(dashboardA.json.employees.find((item) => item.id === employeeALeaveId).status, 'LEAVE');
    assert.equal(dashboardB.json.employees.find((item) => item.id === employeeBId).status, 'WORKING');
    assert.equal(dashboardB.json.employees.find((item) => item.id === employeeBLeaveId).status, 'LEAVE');

    const historyAAll = await jsonRequest(mf, '/api/owner/history', { cookie: adminACookie });
    const historyBAll = await jsonRequest(mf, '/api/owner/history', { cookie: adminBCookie });
    assert.ok(historyAAll.json.items.length > 0);
    assert.ok(historyBAll.json.items.length > 0);
    assert.equal(historyAAll.json.items.every((item) => !item.employeeName.startsWith('Employee B')), true);
    assert.equal(historyBAll.json.items.every((item) => item.employeeName.startsWith('Employee B')), true);
    const historyAForCompanyB = await jsonRequest(
      mf, `/api/owner/history?companyId=${companyB1}`, { cookie: adminACookie },
    );
    assert.equal(historyAForCompanyB.status, 200, historyAForCompanyB.text);
    assert.equal(historyAForCompanyB.json.items.length, 0);
    assert.equal(historyAForCompanyB.json.companies.some((item) => item.id === companyB1), false);
    const auditA = await jsonRequest(mf, '/api/owner/audit', { cookie: adminACookie });
    const auditB = await jsonRequest(mf, '/api/owner/audit', { cookie: adminBCookie });
    assert.ok(auditA.json.items.length > 0);
    assert.ok(auditB.json.items.length > 0);
    assert.equal(auditA.json.items.every((item) => item.companyName !== 'Company B1'), true);
    assert.equal(auditB.json.items.every((item) => item.companyName !== 'Company A1'), true);

    const addCompanyA2 = await jsonRequest(mf, '/api/owner/companies', {
      cookie: adminACookie, method: 'POST', body: {
        name: 'Company A2', code: 'A2_HTTP', requestKey: 'company_a2_create_01',
      },
    });
    assert.equal(addCompanyA2.status, 201, addCompanyA2.text);
    const companiesA = await jsonRequest(mf, '/api/owner/companies', { cookie: adminACookie });
    const companyA2 = companiesA.json.companies.find((item) => item.code === 'A2_HTTP');
    assert.ok(companyA2);
    const transferA = await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminACookie, method: 'PATCH', body: {
        id: employeeAId, name: 'Employee A', loginId: 'employee_a_http', companyId: companyA2.id,
        isActive: true, reason: '통합 테스트 회사 이동', requestKey: 'employee_a_transfer01',
      },
    });
    const transferABack = await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminACookie, method: 'PATCH', body: {
        id: employeeAId, name: 'Employee A', loginId: 'employee_a_http', companyId: companyA1,
        isActive: true, reason: '통합 테스트 원복 이동', requestKey: 'employee_a_transfer02',
      },
    });
    assert.equal(transferA.status, 200, transferA.text);
    assert.equal(transferABack.status, 200, transferABack.text);
    const disposableEmployee = await createEmployee(mf, adminACookie, {
      name: 'Employee Delete', loginId: 'employee_delete_http', password: 'EmployeeD12345',
      companyId: companyA1, requestKey: 'create_employee_del01',
    });
    assert.equal(disposableEmployee.status, 201, disposableEmployee.text);
    const deleteEmployee = await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminACookie, method: 'DELETE', body: {
        id: Number(disposableEmployee.json.id), reason: '통합 테스트 비활성 삭제',
        requestKey: 'delete_employee_test1',
      },
    });
    assert.equal(deleteEmployee.status, 200, deleteEmployee.text);
    const crossCompanyUpdate = await jsonRequest(mf, '/api/owner/companies', {
      cookie: adminBCookie, method: 'PATCH', body: {
        id: companyA2.id, name: 'Cross Updated A2', status: 'INACTIVE',
        reason: '교차 회사 변조 시도', requestKey: 'cross_company_patch01',
      },
    });
    assert.equal(crossCompanyUpdate.status, 404, crossCompanyUpdate.text);
    const inactivateA2 = await jsonRequest(mf, '/api/owner/companies', {
      cookie: adminACookie, method: 'PATCH', body: {
        id: companyA2.id, name: 'Company A2 Inactive', status: 'INACTIVE',
        reason: '통합 테스트 비활성', requestKey: 'company_a2_inactive1',
      },
    });
    assert.equal(inactivateA2.status, 200, inactivateA2.text);
    const companiesBAfter = await jsonRequest(mf, '/api/owner/companies', { cookie: adminBCookie });
    assert.deepEqual(companiesBAfter.json.companies.map((item) => item.name), ['Company B1']);

    const orgAdminPlatformPage = await pageRequest(mf, '/platform', adminACookie);
    assert.ok([303, 307, 308].includes(orgAdminPlatformPage.status));
    assert.equal(new URL(orgAdminPlatformPage.headers.get('location'), ORIGIN).pathname, '/owner');
    const orgAdminTodayPage = await pageRequest(mf, '/today', adminACookie);
    assert.ok([303, 307, 308].includes(orgAdminTodayPage.status));
    assert.equal(new URL(orgAdminTodayPage.headers.get('location'), ORIGIN).pathname, '/owner');
    const employeeOwnerPage = await pageRequest(mf, '/owner', employeeACookie);
    assert.ok([303, 307, 308].includes(employeeOwnerPage.status));
    assert.equal(new URL(employeeOwnerPage.headers.get('location'), ORIGIN).pathname, '/today');
    const employeePlatformPage = await pageRequest(mf, '/platform', employeeACookie);
    assert.ok([303, 307, 308].includes(employeePlatformPage.status));
    assert.equal(new URL(employeePlatformPage.headers.get('location'), ORIGIN).pathname, '/today');
    const unauthenticatedOwnerPage = await pageRequest(mf, '/owner', '');
    const unauthenticatedPlatformPage = await pageRequest(mf, '/platform', '');
    assert.ok([303, 307, 308].includes(unauthenticatedOwnerPage.status));
    assert.ok([303, 307, 308].includes(unauthenticatedPlatformPage.status));
    assert.equal(new URL(unauthenticatedOwnerPage.headers.get('location'), ORIGIN).pathname, '/');
    assert.equal(new URL(unauthenticatedPlatformPage.headers.get('location'), ORIGIN).pathname, '/');
    const logoutA = await jsonRequest(mf, '/api/auth/logout', {
      cookie: employeeACookie, method: 'POST', body: null,
    });
    assert.equal(logoutA.status, 200, logoutA.text);
    assert.equal((await jsonRequest(mf, '/api/today', { cookie: employeeACookie })).status, 401);

    const suspendB = await jsonRequest(mf, '/api/platform/organizations', {
      cookie: ownerCookie, method: 'PATCH', body: {
        id: tenantBId, status: 'SUSPENDED', reason: '통합 테스트 조직 정지',
        requestKey: 'tenant_b_suspend_001',
      },
    });
    assert.equal(suspendB.status, 200, suspendB.text);
    assert.equal((await jsonRequest(mf, '/api/owner/employees', { cookie: adminBCookie })).status, 401);
    assert.equal((await jsonRequest(mf, '/api/today', { cookie: employeeBCookie })).status, 401);
    assert.equal((await jsonRequest(mf, '/api/today', { cookie: employeeBLeaveCookie })).status, 401);
    assert.equal((await jsonRequest(mf, '/api/auth/login', {
      method: 'POST', body: { loginId: 'admin_b_http', password: 'AdminBNew12345' },
    })).status, 401);
    const suspendedDetail = await jsonRequest(
      mf, `/api/platform/organizations?id=${tenantBId}`, { cookie: ownerCookie },
    );
    assert.equal(suspendedDetail.json.organizations[0].status, 'SUSPENDED');
    assert.equal(suspendedDetail.json.organizations[0].companyCount, 1);
    assert.equal(suspendedDetail.json.organizations[0].activeEmployeeCount, 2);

    const reactivateB = await jsonRequest(mf, '/api/platform/organizations', {
      cookie: ownerCookie, method: 'PATCH', body: {
        id: tenantBId, status: 'ACTIVE', reason: '통합 테스트 조직 재활성',
        requestKey: 'tenant_b_activate_001',
      },
    });
    assert.equal(reactivateB.status, 200, reactivateB.text);
    const adminBRelogin = await login(mf, 'admin_b_http', 'AdminBNew12345', '/owner');
    assert.equal((await jsonRequest(mf, '/api/owner/employees', { cookie: adminBCookie })).status, 401);
    assert.equal((await jsonRequest(mf, '/api/today', { cookie: employeeBCookie })).status, 401);
    assert.equal((await jsonRequest(mf, '/api/today', { cookie: employeeBLeaveCookie })).status, 401);
    const preservedB = await jsonRequest(mf, '/api/owner/employees', { cookie: adminBRelogin });
    assert.equal(preservedB.status, 200, preservedB.text);
    assert.deepEqual(preservedB.json.employees.map((item) => item.name).sort(), ['Employee B', 'Employee B Leave']);
  } finally {
    await mf.dispose();
  }
});
