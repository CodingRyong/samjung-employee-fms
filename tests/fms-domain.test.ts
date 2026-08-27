import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeStatusInput } from '../app/lib/fms-domain.ts';

test('출근과 휴가는 외근 전용 필드를 제거한다', () => {
  assert.deepEqual(normalizeStatusInput({ status: 'WORK', siteName: '남으면 안 됨', expectedEndTime: '16:00' }), {
    ok: true, value: { status: 'WORK', siteName: null, expectedEndTime: null },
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
