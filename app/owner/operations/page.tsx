import { APP_ENVIRONMENT, APP_VERSION } from '@/app/lib/app-version';
import { requireAppUser } from '@/app/lib/session';
import { getProductionDatabaseReadiness } from '@/db/simple-service';

export const dynamic = 'force-dynamic';

function formatDate(value: string | null) {
  if (!value) return '기록 없음';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul',
  }).format(parsed);
}

export default async function OperationsPage() {
  await requireAppUser(['ORG_ADMIN', 'PLATFORM_ADMIN']);
  const checkedAt = new Date().toISOString();
  const readiness = await getProductionDatabaseReadiness().catch(() => null);
  const databaseReady = Boolean(readiness?.ready);
  const separateBackupReady = Boolean(readiness?.lastSuccessfulBackupAt
    && readiness.lastBackupStatus === 'SUCCESS');
  return <main className="owner-page operations-page">
    <header className="owner-page-head compact"><div><span>운영</span><h1>Internal Production 상태</h1><p>관리자에게만 보이는 배포·DB·백업 준비 상태입니다.</p></div></header>
    <section className="operations-grid" aria-label="운영 상태">
      <article><span>애플리케이션</span><strong>{APP_VERSION}</strong><small>{APP_ENVIRONMENT}</small><em className="operation-ok">정상</em></article>
      <article><span>실행 환경</span><strong>Cloudflare Workers</strong><small>관리형 자동 복구 · 로컬 공개 포트 없음</small><em className="operation-ok">관리형</em></article>
      <article><span>Database</span><strong>Cloudflare D1</strong><small>{databaseReady ? `Schema ${readiness?.schemaVersion} · Trigger ${readiness?.triggerVersion}` : '준비 상태를 확인할 수 없습니다.'}</small><em className={databaseReady ? 'operation-ok' : 'operation-alert'}>{databaseReady ? '정상' : '확인 필요'}</em></article>
      <article><span>공급자 자동 복구</span><strong>D1 Time Travel</strong><small>Cloudflare가 자동 관리하며 보존 기간은 계정 플랜을 따릅니다.</small><em className="operation-ok">사용 가능</em></article>
      <article><span>별도 보관 백업</span><strong>{formatDate(readiness?.lastSuccessfulBackupAt ?? null)}</strong><small>{separateBackupReady ? '최근 외부 백업 성공' : 'R2/NAS 등 두 번째 보관 위치가 아직 연결되지 않았습니다.'}</small><em className={separateBackupReady ? 'operation-ok' : 'operation-alert'}>{separateBackupReady ? '정상' : 'Pilot 전 필요'}</em></article>
      <article><span>최근 복구 훈련</span><strong>{formatDate(readiness?.lastRestoreTestAt ?? null)}</strong><small>{readiness?.lastRestoreTestStatus ?? 'Production 외부 복구 결과 미연동'}</small><em className={readiness?.lastRestoreTestStatus === 'SUCCESS' ? 'operation-ok' : 'operation-alert'}>{readiness?.lastRestoreTestStatus === 'SUCCESS' ? '통과' : '미연동'}</em></article>
    </section>
    <section className="operations-note"><h2>상태 확인</h2><p>Health Check는 민감정보 없이 앱과 DB 준비 상태만 반환합니다. 별도 보관 백업이 연결되기 전에는 사내 Pilot 출시 조건을 모두 충족한 것으로 표시하지 않습니다.</p><a href="/api/health" rel="noreferrer" target="_blank">Health Check 열기</a><small>확인 시각 {formatDate(checkedAt)}</small></section>
  </main>;
}

