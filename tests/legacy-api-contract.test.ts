import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const legacyRoutes = [
  'app/api/dashboard/route.ts',
  'app/api/status/route.ts',
  'app/api/profile/route.ts',
  'app/api/attendance/route.ts',
  'app/api/leave/route.ts',
];

test('구형 API는 데이터에 접근하지 않고 410 응답으로만 연결된다', () => {
  for (const route of legacyRoutes) {
    const source = readFileSync(new URL(route, root), 'utf8');
    assert.match(source, /legacyRouteGone/);
    assert.doesNotMatch(source, /db\/service|chatgpt-auth|getChatGPTUser/);
  }
});

test('구형 인증·서비스·목업 구현은 활성 소스에서 제거됐다', () => {
  for (const file of [
    'app/chatgpt-auth.ts', 'db/service.ts',
    'app/components/FmsShell.tsx', 'app/components/ModulePage.tsx',
  ]) assert.equal(existsSync(new URL(file, root)), false, file);
});
