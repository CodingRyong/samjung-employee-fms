import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const loginForm = readFileSync(new URL('../app/components/LoginForm.tsx', import.meta.url), 'utf8');
const campaign = readFileSync(new URL('../app/components/FmsCampaign.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const loginRoute = readFileSync(new URL('../app/api/auth/login/route.ts', import.meta.url), 'utf8');

test('로그인 폼은 키보드와 브라우저 자동완성을 지원한다', () => {
  assert.match(loginForm, /<form[^>]+onSubmit=\{submit\}/);
  assert.match(loginForm, /<label htmlFor="login-id">아이디<\/label>/);
  assert.match(loginForm, /id="login-id"/);
  assert.match(loginForm, /autoComplete="username"/);
  assert.match(loginForm, /name="username"/);
  assert.match(loginForm, /<label htmlFor="login-password">비밀번호<\/label>/);
  assert.match(loginForm, /id="login-password"/);
  assert.match(loginForm, /autoComplete="current-password"/);
  assert.match(loginForm, /name="password"/);
  assert.match(loginForm, /disabled=\{loading \|\| credentialsMissing\}/);
  assert.match(loginForm, /role="alert"/);
});

test('기업용 FMS 문구와 간결한 도움말을 사용한다', () => {
  assert.match(loginForm, /삼정 FMS/);
  assert.match(loginForm, /FMS 로그인/);
  assert.match(loginForm, /회사에서 발급받은 계정으로 로그인하세요\./);
  assert.match(loginForm, /로그인에 문제가 있나요\?/);
  assert.match(loginForm, /관리자에게 문의해주세요\./);
  assert.doesNotMatch(loginForm, /직원 전용 FMS|간편 로그인|삼정건설이엔지|삼정이엔씨건축사사무소|삼정이엔엠/);
  assert.match(loginForm, /<FmsCampaign operational \/>/);
  assert.match(campaign, /FIELD[\s\S]+MANAGEMENT[\s\S]+SYSTEM/);
  assert.match(campaign, /직원 상태를[\s\S]+더 빠르고 정확하게/);
});

test('로그인 요청 중복 방지와 짧은 성공 전환을 제공한다', () => {
  assert.match(loginForm, /new FormData\(event\.currentTarget\)/);
  assert.match(loginForm, /matches\('\:-webkit-autofill'\)/);
  assert.match(loginForm, /onAnimationStart=\{\(event\) => detectLateAutofill\('loginId', event\)\}/);
  assert.match(styles, /@keyframes fms-autofill-detected/);
  assert.match(loginForm, /!loginId\.trim\(\) && !autofilled\.loginId/);
  assert.match(loginForm, /!password && !autofilled\.password/);
  assert.match(loginForm, /if \(!submittedLoginId\.trim\(\) \|\| !submittedPassword \|\| loading\) return/);
  assert.match(loginForm, /window\.setTimeout\(syncAutofill, delay\)/);
  assert.match(loginForm, /disabled=\{loading \|\| credentialsMissing\}/);
  assert.match(loginForm, /aria-busy=\{loading\}/);
  assert.match(loginForm, /로그인 중…/);
  assert.match(loginForm, /prefers-reduced-motion: reduce/);
  assert.match(loginForm, /\? 0 : 180/);
  assert.match(loginForm, /window\.location\.assign\(data\.redirectTo \?\? '\/today'\)/);
  assert.match(styles, /\.login-page\.is-leaving \{ opacity: 0; pointer-events: none; \}/);
});

test('로그인 API의 실패 제한과 권한별 이동 계약을 보존한다', () => {
  assert.match(loginRoute, /validateMutationRequest\(request\)/);
  assert.match(loginRoute, /isLoginBlocked\(loginId, request\)/);
  assert.match(loginRoute, /recordLoginFailure\(loginId, request\)/);
  assert.match(loginRoute, /Retry-After': '900'/);
  assert.match(loginRoute, /아이디 또는 비밀번호를 확인해 주세요\./);
  assert.match(loginRoute, /user\.mustChangePassword[\s\S]+\/change-password[\s\S]+homeForRole\(user\.role\)/);
});

test('로그인 전용 반응형 크기와 모바일 캠페인 제거 규칙을 유지한다', () => {
  assert.match(styles, /\.login-page\.fms-login-page \{[\s\S]*?38%[\s\S]*?62%/);
  assert.match(styles, /\.fms-login-panel \{[^}]*460px/);
  assert.match(styles, /\.fms-login-panel \.login-form input \{[^}]*height: 52px;[^}]*border-radius: 14px;/);
  assert.match(styles, /\.fms-login-panel \.login-form > \.login-submit \{[^}]*min-height: 54px;[^}]*border-radius: 14px;/);
  assert.match(styles, /\.fms-login-panel \.login-field > label \{[^}]*font-size: 14px;[^}]*font-weight: 600;/);
  assert.match(styles, /button:not\(\.password-visibility-button\):not\(:disabled\):hover/);
  assert.match(styles, /@media \(max-width: 768px\)[\s\S]*?\.fms-login-page \.login-campaign \{ display: none; \}/);
  assert.match(styles, /width: min\(calc\(100% - 48px\), 420px\)/);
  assert.match(styles, /@media \(max-width: 390px\)[\s\S]*?width: calc\(100% - 40px\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
});
