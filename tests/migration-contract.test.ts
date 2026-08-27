import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const migration = readFileSync(new URL('../drizzle/0004_eminent_shaman.sql', import.meta.url), 'utf8');

test('보안 migration은 기존 업무 테이블이나 사용자 데이터를 삭제하지 않는다', () => {
  assert.doesNotMatch(migration, /DROP\s+(TABLE|COLUMN)/i);
  assert.match(migration, /CREATE TABLE `fms_login_failures`/);
  assert.match(migration, /ADD `must_change_password`/);
  assert.match(migration, /UPDATE `fms_users` SET `must_change_password` = true WHERE `role` = 'EMPLOYEE'/);
});
