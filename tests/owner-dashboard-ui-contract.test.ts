import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const dashboard = readFileSync(new URL('../app/components/OwnerDashboard.tsx', import.meta.url), 'utf8');
const dashboardUi = readFileSync(new URL('../app/components/OwnerDashboardUI.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

test('OWNER 대시보드는 Toolbar와 회사 필터를 공통 컴포넌트로 사용한다', () => {
  assert.match(dashboardUi, /export function OwnerToolbar/);
  assert.match(dashboardUi, /export function CompanyFilter/);
  assert.match(dashboardUi, /role="group"/);
  assert.match(dashboardUi, /aria-pressed=\{activeCompanyId === company\.id\}/);
  assert.match(dashboardUi, /title=\{company\.name\}/);
  assert.match(dashboard, /<OwnerToolbar/);
  assert.match(dashboard, /<CompanyFilter activeCompanyId=\{company\}/);
});

test('새로고침은 마지막 갱신 시각과 실패 상태를 구분하고 중복 클릭을 막는다', () => {
  assert.match(dashboard, /마지막 갱신/);
  assert.match(dashboard, /30초 자동/);
  assert.match(dashboard, /loadError \? '확인 필요' : '정상'/);
  assert.match(dashboard, /disabled=\{refreshing\}/);
  assert.match(dashboard, /setRefreshing\(true\)/);
  assert.match(dashboard, /requestVersion === requestVersionRef\.current\) setRefreshing\(false\)/);
  assert.match(dashboard, /window\.setInterval\(\(\) => void load\(\), 30_000\)/);
});

test('대형 Donut 없이 전체와 4개 운영 상태를 클릭 가능한 공통 KPI로 제공한다', () => {
  assert.match(dashboardUi, /export function KpiCard/);
  assert.match(dashboard, /<KpiCard active=\{statusFilter === 'ALL'\}/);
  assert.match(dashboard, /const statusCodes: OwnerStatusCode\[\] = \['WORKING', 'OUTSIDE', 'OFF_WORK', 'LEAVE', 'UNREGISTERED'\]/);
  assert.match(dashboard, /const kpiStatusCodes: OwnerStatusCode\[\] = \['WORKING', 'OUTSIDE', 'OFF_WORK', 'LEAVE'\]/);
  assert.match(dashboard, /kpiStatusCodes\.map\(\(code\) => <KpiCard/);
  assert.doesNotMatch(dashboard, /status-donut|conic-gradient|role="img"/);
  assert.doesNotMatch(styles, /\.status-donut|\.status-chart-legend/);
  assert.match(styles, /\.status-kpi-grid \{[^}]*repeat\(5, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.kpi-card\.is-active/);
  assert.match(styles, /font-variant-numeric: tabular-nums/);
});

test('검색·상태 배지·Table Shell은 공통 컴포넌트와 접근 가능한 이름을 사용한다', () => {
  assert.match(dashboardUi, /export function SearchField/);
  assert.match(dashboardUi, /<label className="visually-hidden" htmlFor=\{id\}>/);
  assert.match(dashboardUi, /type="search"/);
  assert.match(dashboardUi, /aria-label="검색어 지우기"/);
  assert.match(dashboardUi, /export function StatusBadge/);
  assert.match(dashboardUi, /export function TableShell/);
  assert.match(dashboard, /<TableShell busy=\{!hasLoaded \|\| refreshing\}/);
  assert.match(dashboard, /<div className="employee-status-table">/);
  assert.match(dashboard, /변경 시간 \$\{employee\.updatedTime \?\? '없음'\}/);
});

test('직원 없음·검색 없음·상태 없음·API 오류를 서로 다른 문구로 표시한다', () => {
  assert.match(dashboard, /표시할 직원이 없습니다\./);
  assert.match(dashboard, /검색 결과가 없습니다\./);
  assert.match(dashboard, /선택한 상태의 직원이 없습니다\./);
  assert.match(dashboard, /직원 현황을 불러오지 못했습니다\./);
  assert.match(dashboard, /companyEmployees\.length === 0/);
  assert.match(dashboard, /search\.trim\(\)/);
  assert.match(dashboard, /statusFilter !== 'ALL'/);
});

test('Pass 02 크기 토큰과 Desktop·Tablet·Mobile 밀도 규칙을 유지한다', () => {
  assert.match(styles, /--dashboard-control-height: 42px/);
  assert.match(styles, /--table-header-height: 46px/);
  assert.match(styles, /--table-row-height: 64px/);
  assert.match(styles, /--status-badge-height: 28px/);
  assert.match(styles, /--dashboard-card-padding: 16px/);
  assert.match(styles, /--dashboard-section-gap: 32px/);
  assert.match(styles, /@media \(min-width: 761px\) and \(max-width: 1100px\)/);
  assert.match(styles, /@media \(max-width: 760px\)/);
  assert.match(styles, /html \{[\s\S]*?min-width: 0/);
  assert.match(styles, /\.status-kpi-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.status-kpi-grid \.kpi-all \{ grid-column: 1 \/ -1; \}/);
  assert.match(styles, /\.employee-table-row \.updated-cell \{[^}]*grid-row: 3/);
  assert.doesNotMatch(styles, /\.employee-table-row > span:nth-child\(6\) \{ display: none/);
});

test('검토 기록은 조직 전체 범위를 명시하고 compact action 영역을 유지한다', () => {
  assert.match(dashboard, /조직 전체 · 최근 7일/);
  assert.match(dashboard, /reviewIssues\.slice\(0, 5\)/);
  assert.match(dashboard, /근무기록 보기/);
  assert.match(styles, /\.dashboard-review \{[^}]*padding: 10px 14px/);
  assert.match(styles, /\.dashboard-review header \{[^}]*min-height: 40px/);
});
