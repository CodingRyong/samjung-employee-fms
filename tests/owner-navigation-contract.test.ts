import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';

const ownerFrame = readFileSync(new URL('../app/components/OwnerFrame.tsx', import.meta.url), 'utf8');
const changePasswordForm = readFileSync(new URL('../app/components/ChangePasswordForm.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const workRecords = readFileSync(new URL('../app/components/WorkRecords.tsx', import.meta.url), 'utf8');
const employeeDetail = readFileSync(new URL('../app/components/EmployeeDetail.tsx', import.meta.url), 'utf8');
const leaveManagement = readFileSync(new URL('../app/components/LeaveManagement.tsx', import.meta.url), 'utf8');
const employeeManagement = readFileSync(new URL('../app/components/EmployeeManagement.tsx', import.meta.url), 'utf8');
const logo = statSync(new URL('../public/samjung-logo.png', import.meta.url));

test('OWNER 메뉴는 호스팅 환경에서 기본 페이지 이동을 사용한다', () => {
  assert.doesNotMatch(ownerFrame, /next\/link|<Link/);
  assert.match(ownerFrame, /\['오늘 직원현황', '\/owner'\]/);
  assert.match(ownerFrame, /\['직원관리', '\/owner\/employees'\]/);
  assert.match(ownerFrame, /\['근무기록', '\/owner\/history'\]/);
  assert.match(ownerFrame, /\['휴가관리', '\/owner\/leaves'\]/);
  assert.match(ownerFrame, /<a[^>]+href=\{href\}/);
  assert.doesNotMatch(changePasswordForm, /next\/link|<Link/);
  assert.match(changePasswordForm, /<a className="back-link" href="\/">/);
});

test('OWNER 헤더는 제공된 SAMJUNG 로고 자산을 사용한다', () => {
  assert.ok(logo.size > 0);
  assert.match(ownerFrame, /className="owner-brand-logo"/);
  assert.doesNotMatch(ownerFrame, /brand-mark light">SJ/);
  assert.match(styles, /\.owner-brand-logo::before \{[^}]*samjung-logo\.png/);
});

test('월 선택을 변경하면 대시보드에서 전달된 임시 검토 범위를 제거한다', () => {
  assert.match(workRecords, /month: event\.target\.value, from: '', to: '', page: 1/);
});

test('근무 정정은 저장 전 확인하고 상세·휴가 검색의 오래된 응답을 덮어쓰지 않는다', () => {
  assert.match(workRecords, /근무기록을 수정하시겠습니까\?/);
  assert.match(workRecords, /confirmedFingerprint === correctionFingerprint/);
  assert.match(employeeDetail, /version !== requestVersion\.current/);
  assert.match(leaveManagement, /active: '1', limit: '50'/);
  assert.doesNotMatch(leaveManagement, /fetch\('\/api\/owner\/employees',/);
});

test('직원관리는 전체 조직 데이터를 내려받지 않고 서버 검색과 페이지 이동을 사용한다', () => {
  assert.match(employeeManagement, /pageSize: '30'/);
  assert.match(employeeManagement, /params\.set\('company'/);
  assert.match(employeeManagement, /params\.set\('search'/);
  assert.match(employeeManagement, /companyCounts/);
  assert.match(employeeManagement, /requestVersion/);
  assert.doesNotMatch(employeeManagement, /employees\.filter/);
});
