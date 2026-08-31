# 삼정 직원전용 FMS

삼정건설이엔지, 삼정이엔씨건축사사무소, 삼정이엔엠 직원의 오늘 근무 상태를 간편하게 공유하고 확인하는 사내 운영 시스템입니다.

## 주요 기능

- 직원: 출근, 외근, 휴가 상태 등록과 외근 현장·예상 종료시간 입력
- 조직 관리자: 회사별 직원 현황, 회사·직원 관리, 상태 변경 기록과 감사로그 확인
- 직원 계정: 회사별 추가·수정·비활성화(기록은 보존)
- 플랫폼 관리자: 고객 조직 생성, 상태 변경, 조직별 회사·활성 직원 수 확인
- 권한: `PLATFORM_ADMIN`, `ORG_ADMIN`, `EMPLOYEE`
- 데이터: Cloudflare D1에 사용자, 당일 상태, 이력, 세션 저장
- 반응형 UI: 관리자 PC 화면과 직원 모바일 화면 지원

## 기술 구성

- Next.js / Vinext
- React / TypeScript
- Cloudflare Workers / D1
- Drizzle ORM / Drizzle Kit
- OpenAI Sites

## 로컬 실행

Node.js 22.13 이상이 필요합니다.

```bash
npm install
```

`.dev.vars.example`을 `.dev.vars`로 복사한 다음, OWNER 최초 비밀번호를 문자와 숫자를 포함한 10자 이상의 안전한 값으로 변경합니다.

```bash
cp .dev.vars.example .dev.vars
npm run dev
```

Windows PowerShell에서는 복사 명령으로 `Copy-Item .dev.vars.example .dev.vars`를 사용할 수 있습니다. 빈 DB에서는 OWNER 계정만 준비되며 직원은 OWNER 화면에서 직원별 초기 비밀번호로 추가합니다. 직원은 다음 로그인에서 개인 비밀번호로 반드시 변경합니다.

## 검증

```bash
npm run build
npm run lint
npm run test
npm run test:integration
```

데이터베이스 스키마를 변경한 경우 마이그레이션을 생성하고 `drizzle/`을 함께 커밋합니다.

```bash
npm run db:generate
```

## 공동작업 권장 방식

1. `main`에서 `feature/<작업명>` 브랜치를 생성합니다.
2. 하나의 작업 단위로 커밋합니다.
3. 빌드를 확인한 후 Pull Request를 만듭니다.
4. 코드 리뷰를 거쳐 `main`에 병합합니다.

## 보안 주의사항

- `.dev.vars`, `.env`, 실제 비밀번호는 Git에 커밋하지 않습니다.
- `.wrangler`, `.next`, `dist`, 로컬 D1 데이터는 공유하지 않습니다.
- 운영 배포 시에는 서비스의 비밀값 관리 화면에서 비밀번호를 설정합니다.

## Commercial Phase 2 조직 격리 정책

- 최상위 고객 경계는 `fms_organizations`입니다. 회사, 계정/직원, 상태 이벤트, 휴가,
  일일 상태 캐시, 감사 기록에 `organization_id`를 명시적으로 저장합니다.
- 인증된 서버 세션에서 조직을 결정하며 API payload의 `organization_id`는 권한 근거로 사용하지 않습니다.
- 플랫폼 운영은 `/platform`, 조직 운영은 `/owner`, 직원 셀프 서비스는 `/today`로 분리합니다.
- 기존 `OWNER`가 정확히 한 명인 설치 환경에서는 해당 계정을 삼정 조직/첫 회사에 귀속된
  `PLATFORM_ADMIN`으로 이관합니다. 여러 명이면 임의 승격하지 않고 모두 `ORG_ADMIN`으로 제한한 뒤
  `PLATFORM_ADMIN_SELECTION_REQUIRED` 이관 이슈를 남겨 운영자가 별도로 지정하게 합니다.
  플랫폼 관리자가 삼정 운영 화면으로 이동하더라도 일반 조직 쿼리는 해당 계정의 홈 조직으로 제한됩니다.
- 조직/회사는 물리 삭제하지 않고 `SUSPENDED`/`ARCHIVED` 또는 `INACTIVE` 상태를 사용합니다.
  정지된 조직의 일반 사용자 세션은 폐기되며, 요청마다 조직 활성 상태를 다시 확인합니다.
- 현재 로그인 화면은 조직 식별자를 받지 않으므로 `login_id`는 서비스 전체 고유 정책을 유지합니다.
  기존 SQLite inline unique 제약을 파괴적으로 재작성하지 않기 위해 회사 `code`/`name`도 이번 단계에서는
  서비스 전체 고유입니다.
- `db/dev-tenant-seed.ts`는 명시적으로 호출하는 개발/테스트 도우미이며 production에서는 실행을 거부합니다.
  runtime bootstrap은 테스트 조직을 자동 생성하지 않습니다.

본 저장소는 삼정 사내 FMS 공동개발을 위한 프로젝트입니다.
