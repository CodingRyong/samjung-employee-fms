import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { Miniflare } from 'miniflare';

const ORIGIN = 'http://127.0.0.1:3000';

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

async function jsonRequest(mf, pathname, {
  body, cookie, extraHeaders, method = 'GET',
} = {}) {
  const headers = new Headers({ accept: 'application/json' });
  for (const [name, value] of Object.entries(extraHeaders ?? {})) headers.set(name, value);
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

async function binaryRequest(mf, pathname, cookie) {
  const response = await mf.dispatchFetch(`${ORIGIN}${pathname}`, {
    headers: { accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', cookie },
    redirect: 'manual',
  });
  return { response, status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
}

function inlineColumnValues(sheetXml, column) {
  const cell = new RegExp(`<c r="${column}\\d+" t="inlineStr"><is><t xml:space="preserve">([\\s\\S]*?)<\\/t><\\/is><\\/c>`, 'g');
  return [...sheetXml.matchAll(cell)].map((match) => match[1]);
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

test('Commercial Phase 2/3 HTTP tenant isolation, admin operations and core regression', async () => {
  const mf = new Miniflare({
    modules: builtServerModules(),
    compatibilityDate: '2026-05-15',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: 'phase2-http-integration' },
    bindings: {
      FMS_OWNER_PASSWORD: 'OwnerTest1234',
      FMS_TRUSTED_HOSTS: 'samjung-operations-fms.sanjung6114.chatgpt.site',
      FMS_APP_ENVIRONMENT: 'local-production',
      FMS_RATE_LIMIT_TEST_NOW_MS: '1788105600000',
    },
  });

  try {
    assert.equal((await jsonRequest(mf, '/api/owner/employees')).status, 401);
    assert.equal((await jsonRequest(mf, '/api/owner/employees', {
      cookie: 'samjung_fms_session=forged-session-token',
    })).status, 401);
    const health = await jsonRequest(mf, '/api/health');
    assert.equal(health.status, 200, health.text);
    assert.equal(health.json?.status, 'ok');
    assert.equal(health.json?.database, 'ok');
    assert.equal(health.json?.version, 'v0.9.0-internal');
    assert.equal(health.response.headers.get('x-frame-options'), 'DENY');
    assert.match(health.response.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
    assert.match(health.response.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
    const distributedFailures = await Promise.all(Array.from({ length: 6 }, (_, index) =>
      jsonRequest(mf, '/api/auth/login', {
        method: 'POST',
        body: { loginId: 'phase4_locked_account', password: 'WrongPassword123' },
        extraHeaders: { 'cf-connecting-ip': `203.0.113.${index + 1}` },
      })));
    assert.equal(distributedFailures.filter((result) => result.status === 401).length, 5);
    assert.equal(distributedFailures.filter((result) => result.status === 429).length, 1);
    const distributedRetry = await jsonRequest(mf, '/api/auth/login', {
      method: 'POST',
      body: { loginId: 'phase4_locked_account', password: 'WrongPassword123' },
      extraHeaders: { 'cf-connecting-ip': '198.51.100.99' },
    });
    assert.equal(distributedRetry.status, 429, distributedRetry.text);
    assert.equal(distributedRetry.response.headers.get('retry-after'), '900');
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
    const dashboardLeaveOverrideDenied = await jsonRequest(mf, '/api/owner/status', {
      cookie: adminACookie, method: 'POST', body: {
        employeeId: employeeALeaveId, status: 'WORKING', reason: '휴가 묵시 취소 차단 확인',
        requestKey: 'leave_dashboard_override1',
      },
    });
    assert.equal(dashboardLeaveOverrideDenied.status, 409, dashboardLeaveOverrideDenied.text);
    const simultaneousClockIns = await Promise.all(Array.from({ length: 12 }, () =>
      jsonRequest(mf, '/api/today', {
        cookie: employeeBCookie, method: 'POST', body: {
          action: 'CLOCK_IN', requestKey: 'employee_b_clockin_1',
        },
      })));
    for (const result of simultaneousClockIns) assert.equal(result.status, 200, result.text);
    const employeeBClockIn = simultaneousClockIns[0];
    const replayResults = [];
    for (let index = 0; index < 9; index += 1) {
      replayResults.push(await jsonRequest(mf, '/api/today', {
        cookie: employeeBCookie, method: 'POST', body: {
          action: 'CLOCK_IN', requestKey: 'employee_b_clockin_1',
        },
      }));
    }
    assert.equal(replayResults.every((result) => result.status === 200), true);
    let limitedUniqueRequest = null;
    for (let index = 0; index < 21; index += 1) {
      const result = await jsonRequest(mf, '/api/today', {
        cookie: employeeBCookie, method: 'POST', body: {
          action: 'CLOCK_IN', requestKey: `employee_b_unique_rate_${index}`,
        },
      });
      if (result.status === 429) {
        limitedUniqueRequest = result;
        break;
      }
      assert.equal(result.status, 409, result.text);
    }
    assert.ok(limitedUniqueRequest, 'new mutations must eventually reach the fixed-window limit');
    assert.ok(Number(limitedUniqueRequest.response.headers.get('retry-after')) >= 1);
    const replayAfterLimit = await jsonRequest(mf, '/api/today', {
      cookie: employeeBCookie, method: 'POST', body: {
        action: 'CLOCK_IN', requestKey: 'employee_b_clockin_1',
      },
    });
    assert.equal(replayAfterLimit.status, 200, replayAfterLimit.text);
    const employeeBAfterConcurrency = await jsonRequest(mf, '/api/today', { cookie: employeeBCookie });
    assert.equal(employeeBAfterConcurrency.status, 200, employeeBAfterConcurrency.text);
    assert.equal(employeeBAfterConcurrency.json.timeline.filter((item) => item.eventType === 'CLOCK_IN').length, 1);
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

    const phase3Employee = await createEmployee(mf, adminACookie, {
      name: 'Employee Phase3', loginId: 'employee_phase3_http', password: 'EmployeeP12345',
      companyId: companyA1, requestKey: 'create_employee_p301',
    });
    assert.equal(phase3Employee.status, 201, phase3Employee.text);
    const phase3EmployeeId = Number(phase3Employee.json.id);
    const boundedEmployeeSearch = await jsonRequest(mf,
      '/api/owner/employees?search=Employee%20Phase3&active=1&limit=1', { cookie: adminACookie });
    assert.equal(boundedEmployeeSearch.status, 200, boundedEmployeeSearch.text);
    assert.deepEqual(boundedEmployeeSearch.json.employees.map((employee) => employee.id), [phase3EmployeeId]);
    assert.deepEqual(boundedEmployeeSearch.json.pagination, {
      page: 1, pageSize: 1, total: 1, pageCount: 1,
    });
    const companyAEmployeeCount = boundedEmployeeSearch.json.companyCounts
      .find((count) => count.companyId === companyA1);
    assert.ok(companyAEmployeeCount.total >= 3);
    assert.equal(companyAEmployeeCount.total,
      companyAEmployeeCount.active + companyAEmployeeCount.inactive);
    const todayStatusDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
    const statusDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })
      .format(new Date(Date.now() - 86_400_000));
    const tomorrowStatusDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })
      .format(new Date(Date.now() + 86_400_000));
    const clockInPayload = {
      kind: 'ADD_EVENT', employeeId: phase3EmployeeId, statusDate, eventType: 'CLOCK_IN',
      time: '09:00', reason: '통합 테스트 누락 출근 추가', requestKey: 'phase3_clock_in_0001',
    };
    const clockIn = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: clockInPayload,
    });
    assert.equal(clockIn.status, 200, clockIn.text);
    const replayedClockIn = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: clockInPayload,
    });
    assert.equal(replayedClockIn.status, 200, replayedClockIn.text);
    assert.equal(replayedClockIn.json.replayed, true);
    const changedReplay = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: { ...clockInPayload, time: '09:05' },
    });
    assert.equal(changedReplay.status, 409, changedReplay.text);
    const missingCorrectionReason = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        ...clockInPayload, reason: '', requestKey: 'phase3_missing_reason1',
      },
    });
    assert.equal(missingCorrectionReason.status, 400, missingCorrectionReason.text);
    const futureCorrection = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        kind: 'ADD_EVENT', employeeId: phase3EmployeeId, statusDate: tomorrowStatusDate,
        eventType: 'CLOCK_IN', time: '09:00', reason: '미래 근무 사실 등록 차단 확인',
        requestKey: 'phase3_future_event01',
      },
    });
    assert.equal(futureCorrection.status, 400, futureCorrection.text);
    const clockOut = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        kind: 'ADD_EVENT', employeeId: phase3EmployeeId, statusDate, eventType: 'CLOCK_OUT',
        time: '18:00', reason: '통합 테스트 누락 퇴근 추가', requestKey: 'phase3_clock_out_001',
      },
    });
    assert.equal(clockOut.status, 200, clockOut.text);
    const dailyBeforeCorrection = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${statusDate}&employeeId=${phase3EmployeeId}`,
      { cookie: adminACookie });
    assert.equal(dailyBeforeCorrection.status, 200, dailyBeforeCorrection.text);
    assert.equal(dailyBeforeCorrection.json.items[0].firstClockIn, '09:00');
    const originalClockIn = dailyBeforeCorrection.json.items[0].timeline.find(
      (item) => item.eventType === 'CLOCK_IN' && item.effective,
    );
    const timeCorrection = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        kind: 'TIME_CORRECTION', employeeId: phase3EmployeeId, statusDate,
        eventId: originalClockIn.id, time: '08:55', reason: '출근 시각 확인 후 정정',
        requestKey: 'phase3_time_fix_0001',
      },
    });
    assert.equal(timeCorrection.status, 200, timeCorrection.text);
    const dailyAfterCorrection = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${statusDate}&employeeId=${phase3EmployeeId}`,
      { cookie: adminACookie });
    assert.equal(dailyAfterCorrection.json.items[0].firstClockIn, '08:55');
    assert.equal(dailyAfterCorrection.json.items[0].timeline.some(
      (item) => item.id === originalClockIn.id && item.effective === false,
    ), true);
    const statusCorrection = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        kind: 'STATUS_CORRECTION', employeeId: phase3EmployeeId, statusDate,
        status: 'OFF_WORK', time: '18:05', reason: '최종 상태 확인 후 퇴근 정정',
        requestKey: 'phase3_status_fix_001',
      },
    });
    assert.equal(statusCorrection.status, 200, statusCorrection.text);
    const earlyStatusCorrection = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        kind: 'STATUS_CORRECTION', employeeId: phase3EmployeeId, statusDate,
        status: 'WORKING', time: '08:00', reason: '마지막 기록 이전 정정 차단 확인',
        requestKey: 'phase3_status_early01',
      },
    });
    assert.equal(earlyStatusCorrection.status, 409, earlyStatusCorrection.text);
    const statusCorrectedRecords = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${statusDate}&employeeId=${phase3EmployeeId}`,
      { cookie: adminACookie });
    assert.equal(statusCorrectedRecords.json.items[0].status, 'OFF_WORK');
    assert.equal(statusCorrectedRecords.json.items[0].corrected, true);
    const employeeCorrectionDenied = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: employeeACookie, method: 'POST', body: clockInPayload,
    });
    assert.equal(employeeCorrectionDenied.status, 403, employeeCorrectionDenied.text);
    const crossTenantDetail = await jsonRequest(mf, `/api/owner/employees/${phase3EmployeeId}`,
      { cookie: adminBCookie });
    assert.equal(crossTenantDetail.status, 404, crossTenantDetail.text);
    const tenantBRecords = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${statusDate}`, { cookie: adminBCookie });
    assert.equal(tenantBRecords.json.items.some((item) => item.employeeId === phase3EmployeeId), false);

    const bLeaveBeforeResponse = await jsonRequest(mf,
      `/api/owner/leaves?date=${todayStatusDate}&employeeId=${employeeBLeaveId}&state=ALL`,
      { cookie: adminBCookie });
    assert.equal(bLeaveBeforeResponse.status, 200, bLeaveBeforeResponse.text);
    const bLeaveBefore = bLeaveBeforeResponse.json.items.find((item) => !item.cancelledAt);
    assert.ok(bLeaveBefore);
    const bAuditBeforeCross = await jsonRequest(mf, '/api/owner/audit', { cookie: adminBCookie });
    const bAuditIdsBeforeCross = bAuditBeforeCross.json.items.map((item) => item.id);
    const crossP3Correction = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        kind: 'ADD_EVENT', employeeId: employeeBId, statusDate: todayStatusDate,
        eventType: 'CLOCK_OUT', time: '18:00', reason: '교차 조직 정정 차단',
        requestKey: 'cross_p3_work_fix01',
      },
    });
    assert.equal(crossP3Correction.status, 404, crossP3Correction.text);
    const crossP3LeaveCreate = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'POST', body: {
        employeeId: employeeBId, leaveDate: todayStatusDate, memo: '교차 등록',
        reason: '교차 조직 휴가 등록 차단', requestKey: 'cross_p3_leave_add01',
        confirmConflict: true,
      },
    });
    assert.equal(crossP3LeaveCreate.status, 404, crossP3LeaveCreate.text);
    for (const [method, requestKey] of [['PATCH', 'cross_p3_leave_edit1'], ['DELETE', 'cross_p3_leave_del01']]) {
      const result = await jsonRequest(mf, '/api/owner/leaves', {
        cookie: adminACookie, method, body: {
          leaveId: bLeaveBefore.id, memo: '교차 변경', reason: '교차 조직 휴가 변경 차단', requestKey,
        },
      });
      assert.equal(result.status, 404, `${method}: ${result.text}`);
    }
    const bLeaveAfterResponse = await jsonRequest(mf,
      `/api/owner/leaves?date=${todayStatusDate}&employeeId=${employeeBLeaveId}&state=ALL`,
      { cookie: adminBCookie });
    const bLeaveAfter = bLeaveAfterResponse.json.items.find((item) => item.id === bLeaveBefore.id);
    assert.deepEqual(
      { memo: bLeaveAfter.memo, cancelledAt: bLeaveAfter.cancelledAt, updatedAt: bLeaveAfter.updatedAt },
      { memo: bLeaveBefore.memo, cancelledAt: bLeaveBefore.cancelledAt, updatedAt: bLeaveBefore.updatedAt },
    );
    const bAuditAfterCross = await jsonRequest(mf, '/api/owner/audit', { cookie: adminBCookie });
    assert.deepEqual(bAuditAfterCross.json.items.map((item) => item.id), bAuditIdsBeforeCross);

    const conflictPayload = {
      employeeId: phase3EmployeeId, leaveDate: statusDate, memo: '통합 충돌 휴가',
      reason: '근무 사실 확인 후 충돌 추적', requestKey: 'phase3_leave_conflict1',
    };
    const conflictWarning = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'POST', body: conflictPayload,
    });
    assert.equal(conflictWarning.status, 409, conflictWarning.text);
    assert.equal(conflictWarning.json.requiresConfirmation, true);
    const conflictConfirmed = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'POST', body: { ...conflictPayload, confirmConflict: true },
    });
    assert.equal(conflictConfirmed.status, 200, conflictConfirmed.text);
    const conflictReplay = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'POST', body: { ...conflictPayload, confirmConflict: true },
    });
    assert.equal(conflictReplay.status, 200, conflictReplay.text);
    assert.equal(conflictReplay.json.replayed, true);
    const changedLeaveReplay = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'POST', body: {
        ...conflictPayload, memo: '변경된 충돌 휴가', confirmConflict: true,
      },
    });
    assert.equal(changedLeaveReplay.status, 409, changedLeaveReplay.text);
    const conflictRecords = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${statusDate}&employeeId=${phase3EmployeeId}`,
      { cookie: adminACookie });
    assert.equal(conflictRecords.json.items[0].recordHealth, 'LEAVE_CONFLICT');
    const correctionHistory = await jsonRequest(mf,
      `/api/owner/work-records?view=corrections&employeeId=${phase3EmployeeId}`,
      { cookie: adminACookie });
    assert.equal(correctionHistory.status, 200, correctionHistory.text);
    assert.ok(correctionHistory.json.items.some((item) => item.item === '이벤트 시간 정정'));

    const month = statusDate.slice(0, 7);
    const exportA = await binaryRequest(mf,
      `/api/owner/work-records/export?month=${month}&company=${companyA1}`, adminACookie);
    assert.equal(exportA.status, 200);
    assert.match(exportA.response.headers.get('content-type'), /spreadsheetml/);
    assert.match(exportA.response.headers.get('content-disposition'), /filename\*=UTF-8''/);
    assert.equal(exportA.bytes[0], 0x50);
    assert.equal(exportA.bytes[1], 0x4b);
    const exportFiles = unzipSync(exportA.bytes);
    const exportedXml = Object.entries(exportFiles)
      .filter(([name]) => name.startsWith('xl/worksheets/'))
      .map(([, bytes]) => strFromU8(bytes)).join('\n');
    assert.match(exportedXml, /Employee Phase3/);
    assert.doesNotMatch(exportedXml, /Employee B/);
    assert.doesNotMatch(exportedXml, /Company B1/);
    const exportSummaryXml = strFromU8(exportFiles['xl/worksheets/sheet1.xml']);
    const exportEventXml = strFromU8(exportFiles['xl/worksheets/sheet2.xml']);
    assert.ok(inlineColumnValues(exportSummaryXml, 'D').includes('08:55'));
    assert.ok(inlineColumnValues(exportSummaryXml, 'E').includes('18:00'));
    assert.ok(inlineColumnValues(exportEventXml, 'E').includes('08:55'));
    assert.equal((await binaryRequest(mf, `/api/owner/work-records/export?month=${month}`, ownerCookie)).status, 403);
    assert.equal((await binaryRequest(mf, `/api/owner/work-records/export?month=${month}`, employeeACookie)).status, 403);
    assert.equal((await binaryRequest(mf, '/api/owner/work-records/export?month=2026-13', adminACookie)).status, 400);
    assert.equal((await jsonRequest(mf, '/api/owner/work-records?view=daily&date=2026-99-99',
      { cookie: adminACookie })).status, 400);
    assert.equal((await jsonRequest(mf, '/api/owner/work-records?view=corrections&from=2026-09-01&to=2026-08-01',
      { cookie: adminACookie })).status, 400);
    assert.equal((await jsonRequest(mf, '/api/owner/leaves?month=2026-13',
      { cookie: adminACookie })).status, 400);
    const emptyExport = await binaryRequest(mf,
      '/api/owner/work-records/export?month=1900-01', adminACookie);
    assert.equal(emptyExport.status, 200);
    const emptyFiles = unzipSync(emptyExport.bytes);
    assert.deepEqual(inlineColumnValues(strFromU8(emptyFiles['xl/worksheets/sheet1.xml']), 'C'), ['회사']);
    assert.deepEqual(inlineColumnValues(strFromU8(emptyFiles['xl/worksheets/sheet2.xml']), 'C'), ['회사']);

    const leaveList = await jsonRequest(mf,
      `/api/owner/leaves?month=${month}&employeeId=${phase3EmployeeId}&pageSize=50`, { cookie: adminACookie });
    assert.equal(leaveList.status, 200, leaveList.text);
    assert.equal(leaveList.json.pagination.pageSize, 49);
    assert.equal(leaveList.json.items[0].workEventCount, 2);
    const leaveId = Number(leaveList.json.items[0].id);
    const updateLeave = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'PATCH', body: {
        leaveId, memo: '메모 수정 완료', reason: '통합 테스트 휴가 메모 수정',
        requestKey: 'phase3_leave_update01',
      },
    });
    assert.equal(updateLeave.status, 200, updateLeave.text);
    const updatedLeaveList = await jsonRequest(mf,
      `/api/owner/leaves?month=${month}&employeeId=${phase3EmployeeId}`, { cookie: adminACookie });
    assert.equal(updatedLeaveList.json.items[0].memo, '메모 수정 완료');
    const cancelLeave = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'DELETE', body: {
        leaveId, reason: '통합 테스트 휴가 취소', requestKey: 'phase3_leave_cancel01',
      },
    });
    assert.equal(cancelLeave.status, 200, cancelLeave.text);
    const activeLeavesAfterCancel = await jsonRequest(mf,
      `/api/owner/leaves?month=${month}&employeeId=${phase3EmployeeId}&state=ACTIVE`,
      { cookie: adminACookie });
    assert.equal(activeLeavesAfterCancel.json.items.some((item) => item.id === leaveId), false);
    const cancelledLeavesAfterCancel = await jsonRequest(mf,
      `/api/owner/leaves?month=${month}&employeeId=${phase3EmployeeId}&state=CANCELLED`,
      { cookie: adminACookie });
    const cancelledLeave = cancelledLeavesAfterCancel.json.items.find((item) => item.id === leaveId);
    assert.ok(cancelledLeave.cancelledAt);
    assert.equal(cancelledLeave.cancellationReason, '통합 테스트 휴가 취소');
    const recordsAfterLeaveCancel = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${statusDate}&employeeId=${phase3EmployeeId}`,
      { cookie: adminACookie });
    assert.equal(recordsAfterLeaveCancel.json.items[0].leave, null);
    assert.equal(recordsAfterLeaveCancel.json.items[0].status, 'OFF_WORK');

    const addCompanyA2 = await jsonRequest(mf, '/api/owner/companies', {
      cookie: adminACookie, method: 'POST', body: {
        name: 'Company A2', code: 'A2_HTTP', requestKey: 'company_a2_create_01',
      },
    });
    assert.equal(addCompanyA2.status, 201, addCompanyA2.text);
    const companiesA = await jsonRequest(mf, '/api/owner/companies', { cookie: adminACookie });
    const companyA2 = companiesA.json.companies.find((item) => item.code === 'A2_HTTP');
    assert.ok(companyA2);
    const mixedCompanyEmployee = await createEmployee(mf, adminACookie, {
      name: 'Employee Mixed Company', loginId: 'employee_mixed_http', password: 'EmployeeM12345',
      companyId: companyA1, requestKey: 'create_employee_mix01',
    });
    assert.equal(mixedCompanyEmployee.status, 201, mixedCompanyEmployee.text);
    const mixedEmployeeId = Number(mixedCompanyEmployee.json.id);
    const mixedInitialCookie = await login(mf, 'employee_mixed_http', 'EmployeeM12345', '/change-password');
    const mixedCookieA1 = await changePassword(
      mf, mixedInitialCookie, 'EmployeeM12345', 'EmployeeMNew12345', '/today',
    );
    assert.equal((await jsonRequest(mf, '/api/today', {
      cookie: mixedCookieA1, method: 'POST', body: {
        action: 'CLOCK_IN', requestKey: 'mixed_company_clockin1',
      },
    })).status, 200);
    const mixedTransfer = await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminACookie, method: 'PATCH', body: {
        id: mixedEmployeeId, name: 'Employee Mixed Company', loginId: 'employee_mixed_http',
        companyId: companyA2.id, isActive: true, reason: '당일 회사 이동 검증',
        requestKey: 'mixed_company_transfer1',
      },
    });
    assert.equal(mixedTransfer.status, 200, mixedTransfer.text);
    const mixedCookieA2 = await login(mf, 'employee_mixed_http', 'EmployeeMNew12345', '/today');
    assert.equal((await jsonRequest(mf, '/api/today', {
      cookie: mixedCookieA2, method: 'POST', body: {
        action: 'CLOCK_OUT', requestKey: 'mixed_company_clockout1',
      },
    })).status, 200);
    const mixedA1Records = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${todayStatusDate}&company=${companyA1}&employeeId=${mixedEmployeeId}`,
      { cookie: adminACookie });
    const mixedA2Records = await jsonRequest(mf,
      `/api/owner/work-records?view=daily&date=${todayStatusDate}&company=${companyA2.id}&employeeId=${mixedEmployeeId}`,
      { cookie: adminACookie });
    assert.equal(mixedA1Records.json.items.length, 1);
    assert.equal(mixedA2Records.json.items.length, 1);
    assert.equal(mixedA1Records.json.items[0].companyName, 'Company A1 → Company A2');
    assert.deepEqual(mixedA1Records.json.items[0].timeline.map((item) => item.companyName),
      ['Company A1', 'Company A2']);
    const mixedExport = await binaryRequest(mf,
      `/api/owner/work-records/export?month=${todayStatusDate.slice(0, 7)}&company=${companyA2.id}`,
      adminACookie);
    assert.equal(mixedExport.status, 200);
    const mixedFiles = unzipSync(mixedExport.bytes);
    const mixedSummaryXml = strFromU8(mixedFiles['xl/worksheets/sheet1.xml']);
    const mixedEventXml = strFromU8(mixedFiles['xl/worksheets/sheet2.xml']);
    assert.deepEqual(inlineColumnValues(mixedSummaryXml, 'C'), ['회사', 'Company A1 → Company A2']);
    assert.deepEqual(inlineColumnValues(mixedEventXml, 'C'), ['회사', 'Company A1', 'Company A2']);
    const mixedTransferBack = await jsonRequest(mf, '/api/owner/employees', {
      cookie: adminACookie, method: 'PATCH', body: {
        id: mixedEmployeeId, name: 'Employee Mixed Company', loginId: 'employee_mixed_http',
        companyId: companyA1, isActive: true, reason: '당일 회사 이동 검증 원복',
        requestKey: 'mixed_company_transfer2',
      },
    });
    assert.equal(mixedTransferBack.status, 200, mixedTransferBack.text);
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
    const deletedEmployeeLeave = await jsonRequest(mf, '/api/owner/leaves', {
      cookie: adminACookie, method: 'POST', body: {
        employeeId: Number(disposableEmployee.json.id), leaveDate: todayStatusDate,
        memo: '삭제 직원 등록 시도', reason: '삭제 직원 등록 차단 확인',
        requestKey: 'deleted_employee_leave1',
      },
    });
    assert.equal(deletedEmployeeLeave.status, 409, deletedEmployeeLeave.text);
    const deletedEmployeeEvent = await jsonRequest(mf, '/api/owner/work-records/corrections', {
      cookie: adminACookie, method: 'POST', body: {
        kind: 'ADD_EVENT', employeeId: Number(disposableEmployee.json.id), statusDate: todayStatusDate,
        eventType: 'CLOCK_IN', time: '00:00', reason: '삭제 직원 기록 차단 확인',
        requestKey: 'deleted_employee_event1',
      },
    });
    assert.equal(deletedEmployeeEvent.status, 409, deletedEmployeeEvent.text);
    const deletedDashboardStatus = await jsonRequest(mf, '/api/owner/status', {
      cookie: adminACookie, method: 'POST', body: {
        employeeId: Number(disposableEmployee.json.id), status: 'WORKING',
        reason: '삭제 직원 대시보드 직접 호출 차단', requestKey: 'deleted_dashboard_status1',
      },
    });
    assert.equal(deletedDashboardStatus.status, 404, deletedDashboardStatus.text);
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

test('Internal Production은 migration marker가 없으면 자동 bootstrap하지 않고 health를 닫는다', async () => {
  const mf = new Miniflare({
    modules: builtServerModules(),
    compatibilityDate: '2026-05-15',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: 'phase4-migration-gate' },
    bindings: {
      FMS_OWNER_PASSWORD: 'OwnerTest1234',
      FMS_TRUSTED_HOSTS: 'samjung-operations-fms.sanjung6114.chatgpt.site',
      FMS_APP_ENVIRONMENT: 'internal-production',
    },
  });
  try {
    const response = await mf.dispatchFetch(
      'https://samjung-operations-fms.sanjung6114.chatgpt.site/api/health',
      { headers: { accept: 'application/json' } },
    );
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.equal(payload.status, 'degraded');
    assert.equal(payload.database, 'unavailable');
  } finally {
    await mf.dispose();
  }
});
