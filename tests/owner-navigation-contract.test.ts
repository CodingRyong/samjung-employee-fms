import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';

const ownerFrame = readFileSync(new URL('../app/components/OwnerFrame.tsx', import.meta.url), 'utf8');
const changePasswordForm = readFileSync(new URL('../app/components/ChangePasswordForm.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const logo = statSync(new URL('../public/samjung-logo.png', import.meta.url));

test('OWNER 메뉴는 호스팅 환경에서 기본 페이지 이동을 사용한다', () => {
  assert.doesNotMatch(ownerFrame, /next\/link|<Link/);
  assert.match(ownerFrame, /\['오늘 직원현황', '\/owner'\]/);
  assert.match(ownerFrame, /\['직원관리', '\/owner\/employees'\]/);
  assert.match(ownerFrame, /\['상태기록', '\/owner\/history'\]/);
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
