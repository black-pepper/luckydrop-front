# LuckDrop Frontend

LuckDrop은 다양한 추첨 이벤트를 생성하고 관리할 수 있는 플랫폼의 프론트엔드 애플리케이션입니다. 사용자는 이벤트 코드와 초대 코드를 통해 추첨에 참여하고, 관리자는 대시보드를 통해 이벤트, 경품, 초대 코드를 체계적으로 관리할 수 있습니다.

## 주요 기능

### 참여자 페이지 (Participant)
- **추첨 참여**: 이벤트 코드(`contentCode`)와 초대 코드(`invitationCode`)를 입력하여 실시간 추첨 결과 확인.
- **경품 목록 조회**: 현재 진행 중인 이벤트의 경품 리스트와 잔여 수량 확인.
- **추첨 내역**: 본인이 참여한 추첨 결과 히스토리 조회.
- **반응형 디자인**: 모바일 및 데스크탑 환경에 최적화된 UI 제공.

### 주최자 페이지 (Manager)
- **대시보드**: 전체 이벤트 현황 파악 및 관리.
- **콘텐츠 관리**: 새로운 추첨 이벤트 생성, 수정, 삭제 및 기간 설정.
- **경품 관리**: 이벤트별 경품 등록, 가중치(확률) 설정, 재고 관리 및 이미지 업로드.
- **초대 코드 관리**: 개별 또는 일괄 초대 코드 생성, 사용 횟수 제한 및 유효기간 설정.
- **당첨 결과 추적**: 실시간 당첨 내역 확인 및 경품 지급 상태 관리.
- **인증**: Supabase Auth를 이용한 안전한 주최자 로그인.

## 기술 스택

- **Language**: [TypeScript](https://www.typescriptlang.org/) 6.x
- **Framework / Runtime**: [React](https://react.dev/) 19 + [Vite](https://vite.dev/) 8
- **Build Plugin**: `@vitejs/plugin-react-swc`
- **Routing**: [React Router](https://reactrouter.com/) 7
- **Server State**: [TanStack Query](https://tanstack.com/query/latest) 5
- **UI/Styling**: [Tailwind CSS](https://tailwindcss.com/) 4, [shadcn/ui](https://ui.shadcn.com/) 스타일의 로컬 컴포넌트, [Radix UI](https://www.radix-ui.com/), [lucide-react](https://lucide.dev/)
- **Form/Validation**: [React Hook Form](https://react-hook-form.com/) 7, [Zod](https://zod.dev/) 4
- **Authentication**: [Supabase Auth](https://supabase.com/auth)
- **HTTP Client**: Native [Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API) 기반 custom wrappers
- **Testing**: [Vitest](https://vitest.dev/) 4, Testing Library, jsdom

## 시작하기

### 사전 준비 사항
- Node.js 18.x 이상
- npm 10.x (`packageManager`: `npm@10.9.2`)

### 설치 및 실행

1. **저장소 클론**
   ```sh
   git clone <repository-url>
   cd luckdrop-front
   ```

2. **의존성 설치**
   ```sh
   npm install
   ```

3. **환경 변수 설정**
   `.env.example` 파일을 복사하여 `.env` 파일을 생성하고 필요한 값을 입력합니다.
   ```sh
   cp .env.example .env
   ```
   - `VITE_API_BASE_URL`: 백엔드 API 서버 주소
   - `VITE_SUPABASE_URL`: Supabase 프로젝트 URL
   - `VITE_SUPABASE_ANON_KEY`: Supabase 익명 키
   - `VITE_SUPABASE_REDIRECT_URL`: Supabase 인증 리다이렉트 URL
   - `VITE_ADMIN_LOGIN_REDIRECT_PATH`: 관리자 로그인 후 이동 경로

4. **개발 서버 실행**
   ```sh
   npm run dev
   ```

## 프로젝트 구조

```text
src/
├── api/             # API 통신 클라이언트 및 타입 정의
├── components/      # 공통 UI 컴포넌트 및 도메인별 컴포넌트
│   ├── draw/        # 참여자 추첨 관련 컴포넌트
│   ├── manage/      # 관리자 페이지 관련 컴포넌트
│   └── ui/          # shadcn/ui 기반 기본 컴포넌트
├── data/            # 개발/마이그레이션용 임시 데이터
├── hooks/           # 커스텀 훅
├── lib/             # 외부 라이브러리 설정 (Supabase, utils 등)
├── pages/           # 페이지 컴포넌트 (라우트 단위)
│   └── manage/      # 관리자 관련 페이지
└── test/            # 테스트 관련 설정 및 예시
```

## 스크립트

- `npm run dev`: 개발 서버 실행
- `npm run build`: 프로덕션 빌드
- `npm run build:dev`: development 모드 빌드
- `npm run lint`: 린트 체크
- `npm run preview`: 빌드 결과 미리보기
- `npm run test`: 테스트 실행
- `npm run test:watch`: 테스트 watch 모드 실행

## 라이선스

이 프로젝트는 [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0)에 따라 배포됩니다.

비상업적 목적의 사용, 복제, 수정이 허용됩니다.  
다만 작성자의 명시적인 허가 없이 상업적 목적의 사용은 금지됩니다.

## Cloudflare Pages 수동 미리보기

PR 승인 후 워크플로가 기본·통합 브랜치인 `develop`에 병합되면 쓰기 권한이 있는 사용자가 **Actions → Manual Pages preview → Run workflow**에서 실행할 수 있습니다. 워크플로 브랜치는 `develop`을 선택하고, `source_branch`에는 빌드할 이 저장소의 Git 브랜치 이름을 입력합니다. 예를 들어 `participant-list`를 입력해도 Pages 배포 브랜치는 항상 `manual-test`입니다.

빌드에는 아래 GitHub **저장소 변수**가 필요합니다. 세 값 모두 선택한 브랜치와 브라우저에 공개되므로 개발 환경의 공개 값만 사용합니다.

| GitHub 변수 | Vite 입력 | 용도 |
| --- | --- | --- |
| `DEV_VITE_API_BASE_URL` | `VITE_API_BASE_URL` | 개발 백엔드 API의 HTTPS 주소 |
| `DEV_VITE_SUPABASE_URL` | `VITE_SUPABASE_URL` | 로그인에 사용하는 개발 Supabase 프로젝트의 HTTPS 주소 |
| `DEV_VITE_SUPABASE_ANON_KEY` | `VITE_SUPABASE_ANON_KEY` | 동일 프로젝트의 publishable 키 또는 역할이 `anon`인 레거시 공개 키 |

로그인 콜백은 앱의 기본값인 미리보기 호스트의 `/manage/login`을 사용하고, 로그인 후 기본 이동 경로는 `/manage`입니다. OAuth 로그인을 테스트하려면 개발 Supabase 프로젝트의 허용 리다이렉트 URL이 이 콜백을 포함해야 합니다. 관리는 기존 Supabase 세션과 백엔드의 Bearer 토큰 검증을 사용합니다.

배포 작업은 기존 저장소 변수 `CLOUDFLARE_PROJECT_NAME`과 비밀 `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`으로 프로젝트 설정을 조회합니다. 운영 브랜치를 확인할 수 없거나 `manual-test`이면 업로드 전에 중단합니다. 업로드 후 Cloudflare가 반환한 환경과 브랜치 별칭이 일치해야 실행 요약에 고정 URL을 표시합니다. 현재 프로젝트의 예상 주소는 `https://manual-test.luckydrop-dev.pages.dev`입니다. 같은 별칭은 다음 성공한 수동 배포를 가리킵니다.

[GitHub 수동 실행](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) · [Cloudflare 미리보기 별칭](https://developers.cloudflare.com/pages/configuration/preview-deployments/) · [Wrangler를 통한 직접 업로드](https://developers.cloudflare.com/pages/get-started/direct-upload/)

## Playwright E2E

Install dependencies with `npm ci`, then install Chromium with `npx playwright install --with-deps chromium` (on a machine without sudo, use `npx playwright install chromium` after installing system libraries). Run `npm run test:e2e` for isolated local mocked Chromium tests; no secrets are needed. Vitest continues to collect only `src` tests.

`npm run test:e2e:dev` starts a local app at `http://localhost:8081` that calls the fixed DEV API directly with normal browser CORS. Set `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` to the repository's `DEV_VITE_API_BASE_URL`, `DEV_VITE_SUPABASE_URL`, and `DEV_VITE_SUPABASE_ANON_KEY` values; supply the dedicated account `E2E_EMAIL` and `E2E_PASSWORD` through private local environment variables or Actions Secrets. The test rejects other app, API and Supabase URLs before login and rejects secret/service-role keys. It signs in with Supabase, verifies `/user`, initializes the nickname to `E2E테스터` only if missing, and checks dashboard access in a fresh browser context after reload. Existing nicknames are preserved. Authentication state under `playwright/.auth/` is private, ignored by Git, and removed after the test; do not upload test output or authentication files as artifacts. Trace, video, and screenshots are disabled.

DEV runs on one machine acquire a non-blocking per-user account lock across worktrees; a second local run exits with status 73. The manual GitHub workflow serializes its runs with a concurrency group. These locks do not coordinate different machines or a local run with GitHub Actions, so avoid running those concurrently for the same account.

The mocked workflow runs on pull requests without secrets. The DEV workflow is manual and restricted to trusted `develop` code; it uses the `development` environment and repository variables/secrets. Run it only after the trusted code has landed and verify the dedicated account and backend email-provider support if login or `/user` fails. Select `develop` when dispatching **Playwright DEV smoke**, then choose the suite:

- `smoke` runs the existing authentication check and may initialize a missing nickname.
- `live` requires the dedicated account to already have a completed profile. It uses four isolated browser contexts per game and verifies World Cup and Balance gameplay through the DEV API and SSE. The job logs each scenario and cleanup outcome with the generated game title. A cleanup failure leaves the title available for locating the run's game. Record the workflow SHA, run link, and each outcome when validating a deployment.

The live suite runs after its code lands on `develop`. Both suites use the same DEV configuration, secrets, and workflow lock.

### Visual regression tests

The visual suite covers the host create form and participant result on desktop and mobile using mock data and a fake session. It blocks unexpected external requests and never uses real credentials. CI uses the Playwright 1.66.1 Noble image pinned by digest, a fixed timezone, clock, viewports and the fonts in `e2e/visual/fonts`; remote Google Fonts are blocked. The regular mock and DEV suites remain separate.

Run comparisons in the same container as CI (Docker required):

```sh
docker run --rm --ipc=host -v "$PWD:/work" -w /work \
  -e FONTCONFIG_FILE=/work/e2e/visual/fonts.conf \
  mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 \
  sh -c 'npm ci && npx playwright test -c playwright.visual.config.ts'
```

For an intentional UI change, run the same command with `--update-snapshots` appended to the Playwright command, inspect all changed PNGs against the previous images and the intended design, then commit and review the baseline changes separately. Never update baselines automatically in PR checks. On a comparison failure, CI uploads only the expected, actual and diff PNGs as `visual-differences`; inspect all three before deciding whether a change is intended.

The result fixture uses the 🎁 glyph. The test-only `NotoEmoji-gift.ttf` contains only U+1F381 from [Noto Emoji](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notoemoji), licensed under SIL OFL 1.1 (see `e2e/visual/fonts/NOTO-EMOJI-LICENSE.txt`). It is a monochrome outline; other emoji are outside this subset. To reproduce the font with Python and fonttools 4.60.2:

```sh
curl -fsSL 'https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notoemoji/NotoEmoji%5Bwght%5D.ttf' -o /tmp/NotoEmoji.ttf
# Source SHA-256: de6c18832938afc99caf132b39d6a30a19bac7f2e812e28db2535b4608d27551
python3 -m fontTools.subset /tmp/NotoEmoji.ttf --unicodes=U+1F381 --output-file=e2e/visual/fonts/NotoEmoji-gift.ttf
# Subset SHA-256: 9327f3397a5892c2f59b4abb1f3c571d3fbea60350e809b6842ac7f143094c33
```
