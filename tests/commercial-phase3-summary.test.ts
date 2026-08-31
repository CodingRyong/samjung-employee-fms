import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  koreanLocalDateTimeToIso,
  monthDateRange,
  summarizeAttendanceDay,
  type AttendanceEvent,
  type AttendanceLeave,
} from '../app/lib/attendance-summary.ts';
import type { StatusEventType } from '../app/lib/fms-domain.ts';

let sequence = 0;

function event(eventType: StatusEventType, occurredAt: string, values: Partial<AttendanceEvent> = {}): AttendanceEvent {
  sequence += 1;
  return {
    id: sequence,
    eventType,
    occurredAt,
    createdAt: occurredAt,
    source: 'EMPLOYEE',
    note: '',
    siteName: null,
    expectedEndTime: null,
    correctionOfEventId: null,
    basisEventId: null,
    adminOperation: null,
    actorName: '직원',
    ...values,
  };
}

function leave(): AttendanceLeave {
  return { id: 1, leaveType: 'FULL_DAY', memo: '연차', source: 'ADMIN',
    updatedAt: '2026-08-29T00:00:00.000Z', actorName: '관리자' };
}

function summary(events: AttendanceEvent[], values: { date?: string; today?: string; leave?: AttendanceLeave | null } = {}) {
  return summarizeAttendanceDay({
    statusDate: values.date ?? '2026-08-30',
    today: values.today ?? '2026-08-31',
    events,
    leave: values.leave ?? null,
  });
}

test('일별 요약은 최초 출근·최종 퇴근과 외근 횟수를 사실 이벤트에서 계산한다', () => {
  sequence = 0;
  const result = summary([
    event('CLOCK_IN', '2026-08-30T00:00:00.000Z'),
    event('OUTSIDE_START', '2026-08-30T01:00:00.000Z'),
    event('OUTSIDE_END', '2026-08-30T02:00:00.000Z'),
    event('OUTSIDE_START', '2026-08-30T03:00:00.000Z'),
    event('OUTSIDE_END', '2026-08-30T04:00:00.000Z'),
    event('CLOCK_OUT', '2026-08-30T09:00:00.000Z'),
  ]);
  assert.equal(result.firstClockIn?.occurredAt, '2026-08-30T00:00:00.000Z');
  assert.equal(result.lastClockOut?.occurredAt, '2026-08-30T09:00:00.000Z');
  assert.equal(result.outsideCount, 2);
  assert.equal(result.displayStatus, 'OFF_WORK');
  assert.equal(result.recordHealth, 'NORMAL');
});

test('오늘 출근만 있는 직원은 근무 중이며 퇴근 누락 오류가 아니다', () => {
  sequence = 0;
  const result = summary([event('CLOCK_IN', '2026-08-31T00:00:00.000Z')], {
    date: '2026-08-31', today: '2026-08-31',
  });
  assert.equal(result.displayStatus, 'WORKING');
  assert.equal(result.recordHealth, 'NORMAL');
});

test('과거 미퇴근·외근 미종료·비정상 순서를 우선순위대로 판정한다', () => {
  sequence = 0;
  assert.equal(summary([event('CLOCK_IN', '2026-08-30T00:00:00.000Z')]).recordHealth, 'MISSING_CLOCK_OUT');
  sequence = 0;
  assert.equal(summary([
    event('CLOCK_IN', '2026-08-30T00:00:00.000Z'),
    event('OUTSIDE_START', '2026-08-30T01:00:00.000Z'),
  ]).recordHealth, 'OPEN_OUTSIDE');
  sequence = 0;
  assert.equal(summary([event('OUTSIDE_START', '2026-08-30T01:00:00.000Z')]).recordHealth, 'INVALID_SEQUENCE');
});

test('종일 휴가만 있으면 휴가, 근무 사실이 함께 있으면 충돌이다', () => {
  sequence = 0;
  assert.equal(summary([], { leave: leave() }).displayStatus, 'LEAVE');
  assert.equal(summary([], { leave: leave() }).recordHealth, 'NORMAL');
  assert.equal(summary([event('CLOCK_IN', '2026-08-30T00:00:00.000Z')], { leave: leave() }).recordHealth,
    'LEAVE_CONFLICT');
});

test('시간 정정은 원본을 보존하면서 요약에서 정정 결과만 사용한다', () => {
  sequence = 0;
  const original = event('CLOCK_IN', '2026-08-30T00:12:00.000Z');
  const corrected = event('CLOCK_IN', '2026-08-29T23:57:00.000Z', {
    source: 'ADMIN', adminOperation: 'TIME_CORRECTION', correctionOfEventId: original.id,
  });
  const result = summary([original, corrected, event('CLOCK_OUT', '2026-08-30T09:00:00.000Z')]);
  assert.equal(result.firstClockIn?.id, corrected.id);
  assert.equal(result.effectiveEvents.some((item) => item.id === original.id), false);
  assert.equal(result.corrected, true);
  assert.equal(result.recordHealth, 'ADMIN_CORRECTED');
});

test('관리자 상태 정정은 최초 출근·최종 퇴근 같은 사실 시간을 바꾸지 않는다', () => {
  sequence = 0;
  const clockIn = event('CLOCK_IN', '2026-08-30T00:00:00.000Z');
  const clockOut = event('CLOCK_OUT', '2026-08-30T09:00:00.000Z');
  const override = event('STATUS_RESET', '2026-08-30T10:00:00.000Z', {
    source: 'ADMIN', adminOperation: 'STATUS_CORRECTION', correctionOfEventId: clockOut.id,
  });
  const result = summary([clockIn, clockOut, override]);
  assert.equal(result.displayStatus, 'UNREGISTERED');
  assert.equal(result.firstClockIn?.id, clockIn.id);
  assert.equal(result.lastClockOut?.id, clockOut.id);
  assert.equal(result.factualEvents.includes(override), false);
});

test('Phase 3 이전 operation 없는 관리자 이벤트는 시간 정정으로 오인하지 않는다', () => {
  sequence = 0;
  const original = event('CLOCK_IN', '2026-08-30T00:00:00.000Z');
  const legacyStatusCorrection = event('CLOCK_IN', '2026-08-30T01:00:00.000Z', {
    source: 'ADMIN', correctionOfEventId: original.id, adminOperation: null,
  });
  const result = summary([original, legacyStatusCorrection]);
  assert.equal(result.firstClockIn?.id, original.id);
  assert.equal(result.factualEvents.includes(legacyStatusCorrection), false);
});

test('월 경계와 Asia/Seoul 변환이 내보내기 기준과 일치한다', () => {
  assert.deepEqual(monthDateRange('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
  assert.equal(koreanLocalDateTimeToIso('2026-08-31', '09:00'), '2026-08-31T00:00:00.000Z');
});

test('Phase 3 migration은 추가형이며 불변인 기존 이벤트를 수정하지 않는다', () => {
  const migrations = ['0007_skinny_wendell_vaughn.sql', '0008_green_smasher.sql',
    '0009_eager_lenny_balinger.sql'].map((name) => readFileSync(
    new URL(`../drizzle/${name}`, import.meta.url), 'utf8',
  )).join('\n');
  assert.doesNotMatch(migrations, /\b(?:DROP\s+TABLE|DELETE\s+FROM|TRUNCATE)\b/i);
  assert.match(migrations, /basis_event_id/);
  assert.match(migrations, /admin_operation/);
  assert.doesNotMatch(migrations, /UPDATE\s+`?employee_status_events`?/i);
  assert.match(migrations, /idx_employee_leaves_org_date_employee_active/);
  const runtime = readFileSync(new URL('../db/simple-service.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(runtime, /UPDATE\s+employee_status_events\s+SET\s+admin_operation/i);
});
