# SAMJUNG FMS Internal Production 운영 가이드

기준 버전: `v0.9.0-internal`

## 1. 확정 Architecture

```text
직원 PC / 모바일 PWA
        │ HTTPS
        ▼
Cloudflare Sites access gate (Pilot 사용자 제한)
        │
        ▼
Cloudflare Workers (Vinext production build)
        │ private binding: env.DB
        ▼
Cloudflare D1 (Internal Production DB)
```

- Framework: Next.js App Router 16 + React 19, Vinext/Vite production build
- Runtime: Node 호환 Cloudflare Workers, 프로젝트 엔진 기준 Node.js 22.13 이상
- ORM/DB: Drizzle schema + Cloudflare D1
- Session: D1의 `fms_sessions`, 브라우저에는 HttpOnly/Secure/SameSite=Strict 쿠키만 저장
- Upload: 현재 활성 업로드 기능 없음. R2 binding도 연결하지 않음
- Production URL: `https://samjung-operations-fms.sanjung6114.chatgpt.site`
- 로컬 개발 DB와 운영 D1은 별도 binding/상태 저장소를 사용한다.

현재 시스템은 Windows PC에서 Node process와 `cloudflared`를 계속 실행하는 구조가 아니다. 관리형 Sites/Workers가 process 시작·재시작·장애 복구를 맡으므로 Windows Service, Task Scheduler, 공유기 포트포워딩, Named Tunnel을 추가하지 않는다. 이 선택은 월 고정 origin 서버 비용과 단일 사내 PC 장애점을 줄인다.

## 2. 환경 구분

| 환경 | 실행 방식 | DB | 접속 범위 |
| --- | --- | --- | --- |
| development | `npm run dev` | 프로젝트 로컬 `.wrangler` D1 | localhost |
| internal-production | 검증된 `npm run build` artifact를 Sites에 배포 | Sites project의 관리형 D1 | access gate 승인 사용자 |
| staging | 향후 별도 Site/D1로 추가 | 운영 DB 재사용 금지 | 테스트 사용자 |
| commercial-production | 향후 별도 release channel | 별도 production D1 | 계약 조직 |

비밀값은 Git에 저장하지 않는다. `.env*`, `.dev.vars*`, `.wrangler/`, build output은 `.gitignore` 대상이다. 운영 비밀번호와 향후 backup credential은 Sites/Cloudflare secret store에만 둔다.

## 3. Production Release

개발 PC에서 다음 순서를 지킨다.

1. 변경사항과 migration을 검토한다. `DROP`, reset, force seed가 없는지 확인한다.
2. 배포 전 D1 Time Travel bookmark와 외부 SQL export를 확보한다. 외부 export가 아직 연결되지 않았다면 Pilot 출시 승인을 보류한다.
3. `npm ci`
4. `npx tsc --noEmit`
5. `npm run lint`
6. `npm test`
7. `npm run test:integration`
8. `npm run build`
9. 동일 Git commit의 build artifact만 Sites에 배포한다.
10. Sites migration 완료 뒤 승인된 운영자 세션으로 `/`를 한 번 연다. 앱은 schema 10 `MIGRATING`, trigger 31개 설치 확인이라는 정확한 조건에서만 READY로 승격한다.
11. `/api/health`가 HTTP 200, `status=ok`, `database=ok`, 예상 version인지 확인한다. 조건이 다르면 자동 bootstrap하지 않고 503으로 중단한다.
12. OWNER 운영 화면과 직원 smoke test를 수행한다.

직원이 사용하는 배포 환경에서 source를 직접 고치지 않는다. 로컬 fallback 확인용 `npm start`는 build artifact를 Wrangler local Worker로 실행하고, 별도 `.wrangler/internal-production` D1을 사용하며 `127.0.0.1:3000`에만 bind한다. 인터넷에는 노출하지 않는다.

## 4. 자동 시작·자동 복구

- 활성 구조: Cloudflare Workers 관리형 실행. 사내 PC 로그인/재부팅/절전과 무관하다.
- Worker isolate 비정상 종료: 다음 요청은 관리형 runtime이 새 isolate에서 처리한다.
- DB 초기화: 운영에서는 `fms_system_state`와 필수 trigger를 한 번 확인한다. 정상 상태라면 요청마다 CREATE/ALTER/backfill을 반복하지 않는다.
- Windows Update 후 복구 시험과 `cloudflared` 자동 시작 시험은 로컬 origin 구조를 선택할 때만 적용한다. 현재 구조에는 해당 process가 없다.

향후 불가피하게 사내 Windows origin으로 전환할 때만 별도 변경 승인을 거쳐 Windows Service + Named Tunnel을 사용한다. 이 경우 origin은 `127.0.0.1`, 포트포워딩 금지, 자동 절전/최대절전/네트워크 절전 OFF, 서비스 계정 전용 ACL을 필수로 한다.

## 5. Health Check

- URL: `GET /api/health`
- 정상: HTTP 200, 앱 상태/DB 준비 상태/version/확인 시각만 반환
- 비정상: HTTP 503, `database=not-ready` 또는 `unavailable`
- 노출 금지: DB id/address, credential, environment 전체, stack, 서버 경로, row count
- Health 요청은 migration/seed/backup을 실행하지 않는다.

## 6. Cloudflare proxy / HTTPS / Access

- production은 HTTPS만 허용한다.
- canonical hostname은 `FMS_TRUSTED_HOSTS` allowlist와 기본 Sites hostname으로 제한한다.
- 임의 Host나 HTTP 요청은 421로 거부한다. forwarded host/proto는 신뢰 기준으로 사용하지 않는다.
- client address rate limit은 Cloudflare가 덮어쓴 `CF-Connecting-IP`를 우선한다. production에서 임의 X-Forwarded-For를 신뢰하지 않는다.
- Cloudflare Access/Sites gate는 외부 1차 접근 제한이다. FMS 로그인, role, organization/company authorization은 그대로 유지한다.
- custom domain `fms.<company-domain>`은 도메인 소유권과 DNS가 준비된 뒤 Sites custom domain으로 추가하고 `FMS_TRUSTED_HOSTS`에도 함께 등록한다. 현재 관리형 Sites 배포에는 별도 Named Tunnel이 필요 없다.

## 7. Session·Rate Limit·보안 헤더

- 직원 session: 최대 7일, 사용자당 활성 session 최대 5개
- 조직 관리자: 최대 12시간, 최대 3개
- 플랫폼 관리자: 최대 8시간, 최대 2개
- 비밀번호 변경/reset, 계정 비활성, 회사/조직 비활성 정책에 따라 기존 session을 폐기한다.
- 직원 상태 변경: 사용자당 20회/분
- 관리자 상태·정정·휴가: 관리자당 60회/분
- 직원/회사 관리: 관리자당 30회/5분
- 조직 관리: 플랫폼 관리자당 10회/15분
- 비밀번호 변경: 사용자당 5회/15분
- 제한 초과는 HTTP 429와 `Retry-After`를 반환한다. idempotency key는 별도로 유지한다.
- 응답에는 CSP, HSTS, `nosniff`, no-referrer, iframe 거부, camera/mic/location 차단, noindex 정책을 적용한다.
- production source map은 공개 artifact에 생성하지 않는다.

## 8. DB migration 정책

- Drizzle migration은 순서대로 추가 적용한다.
- production 시작 시 DB reset/drop/force seed를 실행하지 않는다.
- 관리형 production에서 migration marker가 없거나 schema/trigger 수가 다르면 request-path bootstrap을 실행하지 않고 fail closed한다.
- `0010` 적용 후에는 기존 필수 trigger 31개가 모두 확인되는 경우에만 짧은 상태 승격 쿼리를 실행한다. 누락 시 배포를 중단하고 migration/이전 정상 version을 점검한다.
- 개발용 fresh DB bootstrap은 `local-production` 또는 development에만 허용하며 운영 D1에는 사용하지 않는다.
- 실제 직원 계정은 OWNER 직원관리에서 등록한다. development dummy account는 production bootstrap에 넣지 않는다.
- `fms_system_state`의 schema/trigger/migration 상태가 맞지 않으면 readiness를 정상으로 표시하지 않는다.
- trigger 설치를 request마다 반복하지 않으며 실제 `sqlite_schema`의 필수 trigger 개수도 검증한다.
- 배포 전 원격 D1 identity(database name/id, account, plan, data location, current bookmark)를 운영대장에 기록한다. 이 값은 source code나 직원 화면에 노출하지 않는다.

## 9. Backup 정책

### 현재 즉시 사용 가능한 1차 복구

Cloudflare D1 Time Travel은 공급자 관리형으로 자동 동작한다. 보존 기간은 Cloudflare 계정 플랜을 따른다. 이것은 짧은 기간의 point-in-time recovery이며, 다른 저장장치의 독립 backup을 대체하지 않는다.

### Pilot 전 연결할 2차 backup

- 저부하 시간 하루 1회 D1 full SQL export
- Daily 7개 + Weekly 4개 보관
- 목적지: 별도 R2 bucket 또는 회사 NAS/별도 장비 중 최소 한 곳
- export 파일과 함께 SHA-256, byte size, schema version, D1 bookmark, 생성시각 manifest 저장
- export/upload/checksum이 모두 성공한 뒤에만 `last_successful_backup_at`, `last_backup_status=SUCCESS` 갱신
- 실패 시 기존 정상 backup을 삭제하지 않고 관리자에게 실패 상태를 알린다.

예시 명령은 DB 이름과 권한이 확정된 운영 계정에서만 실행한다.

```powershell
npx wrangler d1 export <INTERNAL_PRODUCTION_DB_NAME> --remote --output <SAFE_LOCAL_PATH>\samjung-fms.sql
```

Web application 자체에 backup용 광범위 R2 credential을 추가하지 않는다. 별도 최소권한 scheduler/CI job을 사용한다. 현재 2차 목적지와 credential이 정해지지 않았으므로 자동 export는 **미연결** 상태다.

## 10. Restore 절차

Production 복구는 destructive 작업이므로 사전 승인 후 수행한다.

1. Sites/Access maintenance gate로 신규 write를 차단한다.
2. 현재 D1 bookmark와 가능한 경우 현재 SQL export를 별도로 보존한다.
3. 복구할 backup의 checksum, 생성일, schema version을 확인한다.
4. 먼저 별도 비운영 D1에 SQL을 import한다.
5. `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, 핵심 table count, 필수 trigger, 대표 OWNER/직원 read를 확인한다.
6. 성공한 backup만 production Time Travel/import 후보로 승인한다.
7. production restore 후 migration consistency와 `/api/health`를 확인한다.
8. OWNER/직원 smoke test 후 write gate를 해제한다.
9. 이전 bookmark를 보관해 restore undo 가능성을 남긴다.

자동 테스트는 production을 건드리지 않고 별도 SQLite copy에 전체 migration+trigger+sample event를 넣어 backup copy를 복원하고 integrity/FK/read/write를 확인한다. 실제 원격 D1 별도 복구 훈련은 2차 backup 연결 후 별도로 통과해야 한다.

## 11. Rollback

- Sites의 이전 정상 deployment version과 해당 Git commit을 기록한다.
- 잘못된 UI/API release는 이전 version으로 rollback한다.
- 새 migration이 적용된 경우 이전 앱이 새 schema와 호환되는지 먼저 확인한다.
- DB 자체 rollback이 필요한 경우 단순 앱 rollback으로 처리하지 말고 위 restore 절차를 따른다.
- 업데이트 직전 backup/bookmark가 없으면 schema 변경 release를 승인하지 않는다.

## 12. Pilot 계정·데이터 준비

1. OWNER가 실제 회사별 직원 이름/아이디/초기 비밀번호를 등록한다.
2. 직원은 최초 로그인 후 개인 비밀번호를 설정한다.
3. production에서 가짜 직원, 가짜 event, 가짜 휴가를 조직/기간/감사로그로 식별해 개별 검토한다.
4. DB 전체 reset 대신 승인된 테스트 record만 기존 관리 기능과 audit reason으로 정리한다.
5. Sites access gate에 Pilot 직원 이메일을 추가한다. 계정을 받기 전에는 owner-only 상태를 유지한다.

## 13. 실제 Pilot 검증

- 직원 A: 로그인 → 출근 → 외근 시작 → 외근 종료 → 퇴근
- 직원 B: 로그인 → 휴가 등록
- OWNER: 전체 현황/회사 필터/상세/근무기록/휴가/정정/Excel
- Mobile: 360, 375, 390, 430
- Tablet: 768, 1024
- Desktop: 1366, 1440, 1920
- iOS Safari 홈 화면 추가, Android Chrome, Windows Edge/Chrome PWA 설치를 실제 기기에서 확인한다.
- 오프라인 상태에서 출결 버튼이 성공처럼 바뀌지 않고 재연결 안내가 나오는지 확인한다.
- 자동 update는 금지하며, 새 버전 안내 후 사용자가 새로고침을 선택했을 때만 교체한다.
- 예상 최대 직원 수의 동시 출근 burst와 2배 burst에서 p95/오류/중복/DB queue를 원격 테스트 D1로 측정한다.
- 실제 production build를 최소 24시간 관찰해 memory/timer/refresh/DB error를 확인한다.

## 14. 장애·긴급 접근

- Sites/Workers 장애: Cloudflare dashboard와 deployment log에서 현재 version/상태를 확인하고 이전 version으로 rollback한다.
- D1 장애: health 503과 관리형 platform 상태를 확인한다. raw 오류나 secret을 직원에게 노출하지 않는다.
- 현재 local origin이 없으므로 LAN backup admin port를 열지 않는다. 긴급 관리는 승인된 Cloudflare/Sites 관리자 계정으로 수행한다.
- 외부 backup destination 장애는 성공으로 기록하지 않는다. 운영 화면의 별도 backup 상태가 빨간색으로 유지되어야 한다.

## 15. Pilot Feedback 기록

다음 최소 항목을 사내 운영대장에 남긴다.

| 항목 | 내용 |
| --- | --- |
| 발생시간 | Asia/Seoul 기준 |
| 직원 | 사내 식별 가능한 최소 정보 |
| 기기/브라우저 | 예: Galaxy S24 / Chrome |
| 수행 작업 | 예: 외근 종료 |
| 표시된 오류 | 개인정보/비밀번호 제외 |
| App Version | 예: v0.9.0-internal |
| 재현 여부 | 1회/반복 |
| 조치/담당 | 처리 기록 |

비밀번호, session cookie, token, 전체 개인정보 payload, DB credential은 첨부하지 않는다.

## 16. Pilot 출시 Gate

다음 항목이 모두 완료되기 전에는 “Pilot 출시 완료”로 표시하지 않는다.

- [ ] Pilot 직원 access 사용자 목록 승인 및 등록
- [ ] 실제 운영 D1 identity/plan/backend/bookmark 기록
- [ ] R2/NAS 2차 backup 자동화 및 Daily 7/Weekly 4 확인
- [ ] 별도 비운영 D1 restore 훈련 성공
- [ ] 실제 직원 계정 등록 및 테스트 데이터 검토
- [ ] 실제 모바일/PC PWA 설치와 핵심 시나리오 통과
- [ ] 예상 인원 원격 동시 출근 부하 시험 통과
- [ ] production build 24시간 관찰 통과
- [ ] 배포 전 backup, 이전 version rollback 시험 통과
