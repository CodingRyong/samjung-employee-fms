# 삼정 직원전용 FMS

삼정건설이엔지, 삼정이엔씨건축사사무소, 삼정이엔엠 직원의 오늘 근무 상태를 간편하게 공유하고 확인하는 사내 운영 시스템입니다.

## 주요 기능

- 직원: 출근, 외근, 휴가 상태 등록과 외근 현장·예상 종료시간 입력
- 관리자: 회사별 직원 현황, 원형 현황 그래프, 상태 변경 기록 확인
- 직원 계정: 회사별 추가·수정·비활성화·삭제
- 권한: `OWNER`, `EMPLOYEE`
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

본 저장소는 삼정 사내 FMS 공동개발을 위한 프로젝트입니다.
