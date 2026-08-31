import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const securityMigration = readFileSync(new URL('../drizzle/0004_eminent_shaman.sql', import.meta.url), 'utf8');
const operationMigration = readFileSync(new URL('../drizzle/0005_loud_mentor.sql', import.meta.url), 'utf8');
const runtimeDatabase = readFileSync(new URL('../db/simple-service.ts', import.meta.url), 'utf8');

test('보안 migration은 기존 업무 테이블이나 사용자 데이터를 삭제하지 않는다', () => {
  assert.doesNotMatch(securityMigration, /DROP\s+(TABLE|COLUMN)/i);
  assert.match(securityMigration, /CREATE TABLE `fms_login_failures`/);
  assert.match(securityMigration, /ADD `must_change_password`/);
  assert.match(securityMigration, /UPDATE `fms_users` SET `must_change_password` = true WHERE `role` = 'EMPLOYEE'/);
});

test('Core Operation migration은 추가형이며 기존 데이터를 삭제하지 않는다', () => {
  assert.doesNotMatch(operationMigration, /\bDROP\s+(?:TABLE|COLUMN|INDEX|TRIGGER)\b/i);
  assert.doesNotMatch(operationMigration, /\bDELETE\s+FROM\b/i);
  assert.doesNotMatch(operationMigration, /CREATE\s+TRIGGER/i);
  assert.match(operationMigration, /ALTER TABLE `fms_companies` ADD `timezone`/);
  assert.match(operationMigration, /CREATE TABLE `employee_status_events`/);
  assert.match(operationMigration, /CREATE TABLE `employee_leaves`/);
  assert.match(operationMigration, /CREATE TABLE `fms_audit_logs`/);
  assert.match(operationMigration, /CREATE TABLE `fms_owner_company_access`/);
});

test('Core Operation migration은 권한 매핑과 무손실 백필을 포함한다', () => {
  assert.match(operationMigration, /INSERT OR IGNORE INTO `fms_owner_company_access`/);
  assert.match(operationMigration, /INSERT OR IGNORE INTO `employee_status_events`/);
  assert.match(operationMigration, /INSERT OR IGNORE INTO `employee_leaves`/);
  assert.match(operationMigration, /legacy_history_/);
  assert.match(operationMigration, /legacy_status_/);
  assert.match(operationMigration, /length\(trim\(`reason`\)\) BETWEEN 2 AND 300/);
  assert.match(operationMigration, /system_core_operation_phase1_backfill/);
});

test('Core Operation 무결성 트리거는 runtime bootstrap에서 원자적으로 설치된다', () => {
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_employee/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_status_events_validate_target/);
  assert.match(runtimeDatabase, /STATUS_EVENT_TARGET_MISMATCH/);
  assert.match(runtimeDatabase, /EMPLOYEE_EVENT_IDENTITY_MISMATCH/);
  assert.match(runtimeDatabase, /STALE_ADMIN_CORRECTION/);
  assert.match(runtimeDatabase, /INVALID_STATUS_TRANSITION/);
  assert.match(runtimeDatabase, /EMPLOYEE_ON_LEAVE/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_leaves_validate_target/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_leaves_protect_identity/);
  assert.match(runtimeDatabase, /EMPLOYEE_LEAVE_IDENTITY_MISMATCH/);
  assert.match(runtimeDatabase, /LEAVE_IDENTITY_IMMUTABLE/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_leaves_cancel_immutable/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_leaves_no_delete/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS fms_audit_logs_validate_leave_basis/);
  assert.match(runtimeDatabase, /STALE_LEAVE_CORRECTION/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_status_events_no_update/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS employee_status_events_no_delete/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS fms_audit_logs_no_update/);
  assert.match(runtimeDatabase, /CREATE TRIGGER IF NOT EXISTS fms_audit_logs_no_delete/);
});
