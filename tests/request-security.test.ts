import assert from 'node:assert/strict';
import test from 'node:test';
import { validateMutationRequest } from '../app/lib/request-security.ts';

function request(headers: Record<string, string> = {}) {
  return new Request('https://fms.example/api/today', { method: 'POST', headers });
}

test('동일 출처 JSON 요청을 허용한다', () => {
  assert.equal(validateMutationRequest(request({
    Origin: 'https://fms.example',
    'Sec-Fetch-Site': 'same-origin',
    'Content-Type': 'application/json; charset=utf-8',
  }), { production: true }), null);
});

test('교차 출처와 production의 출처 없는 요청을 거부한다', () => {
  assert.equal(validateMutationRequest(request({
    Origin: 'https://attacker.example',
    'Content-Type': 'application/json',
  }), { production: true })?.status, 403);
  assert.equal(validateMutationRequest(request({ 'Content-Type': 'application/json' }), { production: true })?.status, 403);
  assert.equal(validateMutationRequest(request({
    Origin: 'https://fms.example',
    'Sec-Fetch-Site': 'cross-site',
    'Content-Type': 'application/json',
  }), { production: true })?.status, 403);
});

test('JSON이 필요한 API에서 다른 Content-Type을 거부한다', () => {
  assert.equal(validateMutationRequest(request({ Origin: 'https://fms.example' }), { production: true })?.status, 415);
  assert.equal(validateMutationRequest(request({ Origin: 'https://fms.example' }), {
    production: true, requireJson: false,
  }), null);
});
