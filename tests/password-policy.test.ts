import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validateNewPassword,
} from '../app/lib/password-policy.ts';

test('새 비밀번호는 최소 길이와 문자·숫자 조건을 충족해야 한다', () => {
  assert.ok(validateNewPassword(`a${'b'.repeat(PASSWORD_MIN_LENGTH - 3)}1`));
  assert.equal(validateNewPassword(`a${'b'.repeat(PASSWORD_MIN_LENGTH - 2)}1`), null);
  assert.ok(validateNewPassword('abcdefghij'));
  assert.ok(validateNewPassword('1234567890'));
  assert.equal(validateNewPassword('삼정안전비밀번호123'), null);
});

test('너무 긴 값, 제어문자, 로그인 아이디와 같은 비밀번호를 거부한다', () => {
  assert.ok(validateNewPassword(`a1${'b'.repeat(PASSWORD_MAX_LENGTH)}`));
  assert.ok(validateNewPassword('안전한비번1\n추가'));
  assert.ok(validateNewPassword('employee1', 'employee1'));
});
