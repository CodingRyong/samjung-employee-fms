import assert from 'node:assert/strict';
import test from 'node:test';
import { getChangedEmployeeIds, type DashboardEmployeeSnapshot } from '../app/lib/dashboard-motion.ts';

const employee: DashboardEmployeeSnapshot = {
  id: 1,
  name: '박영수',
  companyId: 1,
  companyName: '삼정건설이엔지',
  status: 'UNREGISTERED',
  siteName: null,
  expectedEndTime: null,
  updatedTime: null,
  overdue: false,
};

test('최초 직원 현황 로딩은 변경 행으로 표시하지 않는다', () => {
  assert.deepEqual(getChangedEmployeeIds([], [employee]), []);
});

test('표시되는 상태가 바뀐 직원만 변경 행으로 찾는다', () => {
  const unchanged = { ...employee };
  const changed = { ...employee, id: 2, name: '김정희', status: 'OUTSIDE', siteName: '강남 현장', expectedEndTime: '16:00' };
  const previous = [employee, { ...changed, status: 'WORK', siteName: null, expectedEndTime: null }];

  assert.deepEqual(getChangedEmployeeIds(previous, [unchanged, changed]), [2]);
});

test('초기 로딩 이후 새로 추가된 직원은 변경 행으로 찾는다', () => {
  assert.deepEqual(getChangedEmployeeIds([employee], [employee, { ...employee, id: 3, name: '이민수' }]), [3]);
});
