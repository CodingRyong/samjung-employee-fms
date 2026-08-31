import assert from 'node:assert/strict';
import test from 'node:test';
import {
  employeeTransitionError,
  eventForAdminStatus,
  normalizeAdminReason,
  normalizeStatusInput,
  statusAfterEvent,
  workStatusFromEvent,
  type EmployeeEventType,
  type WorkStatusCode,
} from '../app/lib/fms-domain.ts';

test('출근과 휴가는 외근 전용 필드를 제거한다', () => {
  assert.deepEqual(normalizeStatusInput({ status: 'WORK', siteName: '남으면 안 됨', expectedEndTime: '16:00' }), {
    ok: true, value: { status: 'WORKING', siteName: null, expectedEndTime: null },
  });
  assert.deepEqual(normalizeStatusInput({ status: 'LEAVE' }), {
    ok: true, value: { status: 'LEAVE', siteName: null, expectedEndTime: null },
  });
});

test('외근 현장과 24시간 형식 종료시간을 검증한다', () => {
  assert.deepEqual(normalizeStatusInput({ status: 'OUTSIDE', siteName: '  강남 현장  ', expectedEndTime: '23:59' }), {
    ok: true, value: { status: 'OUTSIDE', siteName: '강남 현장', expectedEndTime: '23:59' },
  });
  assert.equal(normalizeStatusInput({ status: 'OUTSIDE', siteName: '', expectedEndTime: '16:00' }).ok, false);
  assert.equal(normalizeStatusInput({ status: 'OUTSIDE', siteName: '현장', expectedEndTime: '24:00' }).ok, false);
  assert.equal(normalizeStatusInput({ status: 'OUTSIDE', siteName: '현장', expectedEndTime: '9:00' }).ok, false);
});

test('미등록은 OWNER 흐름에서만 허용한다', () => {
  assert.equal(normalizeStatusInput({ status: 'UNREGISTERED' }).ok, false);
  assert.deepEqual(normalizeStatusInput({ status: 'UNREGISTERED' }, true), {
    ok: true, value: { status: 'UNREGISTERED', siteName: null, expectedEndTime: null },
  });
  assert.equal(normalizeStatusInput({ status: 'UNKNOWN' }, true).ok, false);
});

test('직원 상태 전환 허용 규칙을 모든 현재 상태와 이벤트 조합에 적용한다', () => {
  const statuses: WorkStatusCode[] = ['UNREGISTERED', 'WORKING', 'OUTSIDE', 'OFF_WORK'];
  const events: EmployeeEventType[] = ['CLOCK_IN', 'OUTSIDE_START', 'OUTSIDE_END', 'CLOCK_OUT'];
  const allowed = new Set([
    'UNREGISTERED:CLOCK_IN',
    'WORKING:OUTSIDE_START',
    'WORKING:CLOCK_OUT',
    'OUTSIDE:OUTSIDE_END',
    'OUTSIDE:CLOCK_OUT',
  ]);

  for (const status of statuses) {
    for (const event of events) {
      const key = `${status}:${event}`;
      assert.equal(employeeTransitionError(status, event), allowed.has(key) ? null : (
        status === 'OFF_WORK'
          ? '오늘 퇴근이 완료되어 상태를 다시 변경할 수 없습니다.'
          : '현재 상태에서는 요청한 처리를 할 수 없습니다.'
      ), key);
    }
  }
});

test('휴가일에는 모든 직원 근무 이벤트를 거부한다', () => {
  const events: EmployeeEventType[] = ['CLOCK_IN', 'OUTSIDE_START', 'OUTSIDE_END', 'CLOCK_OUT'];
  for (const event of events) {
    assert.equal(
      employeeTransitionError('UNREGISTERED', event, true),
      '휴가일에는 근무 상태를 변경할 수 없습니다.',
    );
  }
});

test('이벤트로부터 현재 상태를 일관되게 파생한다', () => {
  assert.equal(statusAfterEvent('CLOCK_IN'), 'WORKING');
  assert.equal(statusAfterEvent('OUTSIDE_START'), 'OUTSIDE');
  assert.equal(statusAfterEvent('OUTSIDE_END'), 'WORKING');
  assert.equal(statusAfterEvent('CLOCK_OUT'), 'OFF_WORK');
  assert.equal(statusAfterEvent('STATUS_RESET'), 'UNREGISTERED');
  assert.equal(workStatusFromEvent(null), 'UNREGISTERED');
  assert.equal(workStatusFromEvent(undefined), 'UNREGISTERED');
  assert.equal(workStatusFromEvent('CLOCK_OUT'), 'OFF_WORK');
});

test('관리자 정정은 상태를 불변 이벤트로 변환한다', () => {
  assert.equal(eventForAdminStatus('UNREGISTERED'), 'STATUS_RESET');
  assert.equal(eventForAdminStatus('WORKING'), 'CLOCK_IN');
  assert.equal(eventForAdminStatus('OUTSIDE'), 'OUTSIDE_START');
  assert.equal(eventForAdminStatus('OFF_WORK'), 'CLOCK_OUT');
});

test('관리자 수정 사유는 공백을 제거하고 2자 이상만 허용한다', () => {
  assert.equal(normalizeAdminReason('  지각 보정  '), '지각 보정');
  assert.equal(normalizeAdminReason(''), null);
  assert.equal(normalizeAdminReason('a'), null);
  assert.equal(normalizeAdminReason(null), null);
  assert.equal(normalizeAdminReason('x'.repeat(400))?.length, 300);
});
