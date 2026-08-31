import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';

const ownerFrame = readFileSync(new URL('../app/components/OwnerFrame.tsx', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
const changePasswordForm = readFileSync(new URL('../app/components/ChangePasswordForm.tsx', import.meta.url), 'utf8');
const employeeToday = readFileSync(new URL('../app/components/EmployeeToday.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const workRecords = readFileSync(new URL('../app/components/WorkRecords.tsx', import.meta.url), 'utf8');
const employeeDetail = readFileSync(new URL('../app/components/EmployeeDetail.tsx', import.meta.url), 'utf8');
const leaveManagement = readFileSync(new URL('../app/components/LeaveManagement.tsx', import.meta.url), 'utf8');
const employeeManagement = readFileSync(new URL('../app/components/EmployeeManagement.tsx', import.meta.url), 'utf8');
const pwaManager = readFileSync(new URL('../app/components/PwaManager.tsx', import.meta.url), 'utf8');
const logo = statSync(new URL('../public/samjung-logo.png', import.meta.url));
const socialPreview = statSync(new URL('../public/og-fms.png', import.meta.url));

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

test('제품 브랜드는 모든 핵심 화면과 공유 메타데이터에서 삼정 FMS로 통일한다', () => {
  assert.match(ownerFrame, /<strong className="owner-brand-title">삼정 FMS<\/strong>/);
  assert.match(ownerFrame, /<small className="owner-brand-role">OWNER<\/small>/);
  assert.equal((ownerFrame.match(/<OwnerBrand \/>/g) ?? []).length, 2);
  assert.match(ownerFrame, /현재 조직/);
  assert.doesNotMatch(ownerFrame, /organizationName\} 직원현황/);
  assert.match(changePasswordForm, /<strong>삼정 FMS<\/strong>/);
  assert.match(employeeToday, /<strong>삼정 FMS<\/strong>/);
  assert.match(layout, /title: '삼정 FMS'/);
  assert.match(layout, /url: '\/og-fms\.png'/);
  assert.ok(socialPreview.size > 0);
});

test('사이드바 메뉴와 숫자 배지는 공통 컴포넌트와 토큰으로 정렬한다', () => {
  assert.match(ownerFrame, /function SidebarItem\(/);
  assert.match(ownerFrame, /className=\{`owner-sidebar-item/);
  assert.match(ownerFrame, /className="owner-sidebar-badge"/);
  assert.match(ownerFrame, /className="owner-sidebar-label"/);
  assert.match(ownerFrame, /badge=\{index \+ 1\}/);

  assert.match(styles, /--sidebar-menu-height: 54px/);
  assert.match(styles, /--sidebar-badge-size: 26px/);
  const itemRule = styles.match(/\.owner-sidebar-item \{([^}]*)\}/)?.[1] ?? '';
  assert.match(itemRule, /height: var\(--sidebar-menu-height\)/);
  assert.match(itemRule, /align-items: center/);
  assert.match(itemRule, /gap: var\(--sidebar-menu-gap\)/);

  const badgeRule = styles.match(/\.owner-sidebar-badge \{([^}]*)\}/)?.[1] ?? '';
  assert.match(badgeRule, /display: inline-flex/);
  assert.match(badgeRule, /width: var\(--sidebar-badge-size\)/);
  assert.match(badgeRule, /height: var\(--sidebar-badge-size\)/);
  assert.match(badgeRule, /align-items: center/);
  assert.match(badgeRule, /justify-content: center/);
  assert.match(badgeRule, /padding: 0/);
  assert.match(badgeRule, /line-height: 1/);
  assert.match(badgeRule, /font-variant-numeric: tabular-nums/);
});

test('활성·focus·반응형 메뉴 상태와 reduced-motion의 정적 로고 정렬을 보존한다', () => {
  assert.ok((ownerFrame.match(/aria-current=\{active \? 'page' : undefined\}/g) ?? []).length >= 2);
  assert.match(styles, /\.owner-sidebar-item\.active \{[^}]*background: var\(--ink\)[^}]*color: #fff/);
  assert.match(styles, /:where\(button, a, input, select, textarea, \[tabindex\]\):focus-visible/);
  assert.match(styles, /@media \(min-width: 761px\) and \(max-width: 1100px\)/);
  assert.match(styles, /@media \(max-width: 760px\)/);
  assert.match(styles, /\.owner-mobile-nav \{[^}]*overflow-x: auto/);
  const reducedMotion = styles.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.doesNotMatch(reducedMotion, /transform: none !important/);
});

test('OWNER 모달은 페이지 애니메이션에 갇히지 않고 현재 화면 안에서 스크롤된다', () => {
  const contentEnter = styles.match(/@keyframes fms-content-enter \{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(contentEnter, /to \{ opacity: 1; transform: none; \}/);
  assert.doesNotMatch(contentEnter, /to \{[^}]*translateY\(0\)/);

  const ownerPageRule = styles.match(/\.owner-page \{([^}]*)\}/)?.[1] ?? '';
  assert.match(ownerPageRule, /animation: fms-content-enter var\(--motion-page\) var\(--motion-ease\)/);
  assert.doesNotMatch(ownerPageRule, /animation:[^;]*\bboth\b/);
  const employeeShellRule = styles.match(/\.employee-shell \{([^}]*)\}/)?.[1] ?? '';
  assert.doesNotMatch(employeeShellRule, /animation:[^;]*\bboth\b/);

  const backdropRule = styles.match(/\.modal-backdrop \{([^}]*)\}/)?.[1] ?? '';
  assert.match(backdropRule, /position: fixed/);
  assert.match(backdropRule, /height: 100vh/);
  assert.match(backdropRule, /height: 100dvh/);
  assert.match(backdropRule, /overflow-y: auto/);

  const modalRule = styles.match(/\.simple-modal \{([^}]*)\}/)?.[1] ?? '';
  assert.match(modalRule, /max-height: calc\(100vh - 40px\)/);
  assert.match(modalRule, /max-height: calc\(100dvh - 40px\)/);
  assert.match(modalRule, /overflow-y: auto/);
});

test('모바일 보조 메뉴는 기능을 유지하면서 작은 텍스트 액션으로 표시한다', () => {
  assert.match(ownerFrame, /aria-label="관리 및 계정" className="owner-mobile-actions" role="group"/);
  assert.match(ownerFrame, /className="owner-mobile-logout"/);
  assert.match(ownerFrame, /href="\/platform">플랫폼/);
  assert.match(ownerFrame, /href="\/owner\/operations">운영/);
  assert.match(ownerFrame, /href="\/change-password">비밀번호/);

  const actionsRule = styles.match(/\.owner-mobile-actions a, \.owner-mobile-actions button \{([^}]*)\}/)?.[1] ?? '';
  assert.match(actionsRule, /min-height: 36px/);
  assert.match(actionsRule, /background: transparent/);
  assert.match(actionsRule, /color: var\(--muted\)/);
  assert.doesNotMatch(actionsRule, /border-radius: 999px|background: var\(--cloud\)/);
  assert.match(styles, /\.owner-mobile-actions \.owner-mobile-logout \{[^}]*border-left: 1px solid var\(--line-soft\)/);
  assert.match(styles, /\.owner-mobile-actions \{ justify-content: flex-end; gap: 0; overflow-x: auto/);
  assert.match(styles, /\.owner-mobile-actions a, \.owner-mobile-actions button \{ min-height: 36px; flex: 0 0 auto/);
});

test('PWA 연결 상태는 서버와 브라우저의 첫 화면을 동일하게 렌더링한다', () => {
  assert.match(pwaManager, /const \[online, setOnline\] = useState\(true\)/);
  assert.match(pwaManager, /setOnline\(navigator\.onLine\)/);
  assert.doesNotMatch(pwaManager, /useState\(\(\) => typeof navigator/);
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

test('직원 추가 폼은 회사 로딩과 입력 검증을 저장 상태와 구분한다', () => {
  assert.match(employeeManagement, /const fallbackCompanyId = data\.companies\.find/);
  assert.match(employeeManagement, /setForm\(\(current\) => current\.id \|\| current\.companyId \|\| !fallbackCompanyId/);
  assert.match(employeeManagement, /\{ \.\.\.current, companyId: fallbackCompanyId \}/);
  assert.match(employeeManagement, /\{!form\.companyId && <option value=\{0\}>회사 선택<\/option>\}/);
  assert.match(employeeManagement, /validateNewPassword\(form\.password, normalizedLoginId\)/);
  assert.match(employeeManagement, /className="form-validation-message"/);
  assert.match(employeeManagement, /aria-busy=\{saving\}/);
  assert.match(employeeManagement, /disabled=\{saving \|\| Boolean\(saveIssue\)\}/);

  assert.match(styles, /button:disabled \{ cursor: not-allowed; opacity: \.55; \}/);
  assert.match(styles, /button\.is-pending:disabled, button\[aria-busy="true"\]:disabled \{ cursor: wait; \}/);
});

test('직원 추가 모달의 입력칸과 버튼은 같은 기준선과 크기 체계를 사용한다', () => {
  assert.match(styles, /--form-control-height: 50px/);
  assert.match(styles, /\.employee-form-grid > label \+ label \{ margin-top: 0; \}/);

  const toggleRule = styles.match(/\.employee-form-modal \.password-input-wrap button \{([^}]*)\}/)?.[1] ?? '';
  assert.match(toggleRule, /top: 7px/);
  assert.match(toggleRule, /bottom: 7px/);
  assert.match(toggleRule, /min-height: 0/);
  assert.match(toggleRule, /border-radius: var\(--radius-sm\)/);

  const actionRule = styles.match(/\.employee-form-modal \.modal-actions button \{([^}]*)\}/)?.[1] ?? '';
  assert.match(actionRule, /height: var\(--form-control-height\)/);
  assert.match(actionRule, /align-items: center/);
  assert.match(actionRule, /justify-content: center/);
  assert.match(actionRule, /border-radius: var\(--radius-md\)/);
  assert.match(styles, /\.employee-form-modal \.modal-actions \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
});
