<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/chanho4702/chanho4702/main/assets/brand/workpage-wordmark-dark.svg"><img src="https://raw.githubusercontent.com/chanho4702/chanho4702/main/assets/brand/workpage-wordmark-light.svg" alt="WorkPage" height="56"></picture>

**팀 문서·위키 — WorkPage 프론트엔드**

<a href="https://github.com/chanho4702"><img src="https://img.shields.io/badge/part_of-Work-8FAEFF?style=flat-square&labelColor=121826" alt="part of Work"></a>
<img src="https://img.shields.io/badge/WorkPage-frontend-4F63D8?style=flat-square&labelColor=121826" alt="WorkPage frontend">

</div>

---

# wiki-front — 위키 서비스 프론트엔드

**직접 호스팅하는 위키 프론트엔드 — 스페이스·계층 페이지·버전 히스토리·실시간 공동 편집을 React 19와 TipTap으로.**

*A self-hosted team wiki: spaces, page trees, version history, and realtime co-editing in React 19 + TipTap.*

<sub>Jira, Confluence, Atlassian은 Atlassian Pty Ltd의 상표이며 본 제품은 Atlassian과 무관합니다.</sub>

[![CI](https://github.com/chanho4702/WIKI/actions/workflows/ci.yml/badge.svg)](https://github.com/chanho4702/WIKI/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![TipTap](https://img.shields.io/badge/TipTap-2.27-0D0D0D?logo=tiptap&logoColor=white)
![Self-hosted](https://img.shields.io/badge/deployment-self--hosted-0b7285)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## 특징

- **스페이스와 계층 페이지 트리** — `parentId` 트리를 `@dnd-kit` 드래그로 이동·정렬하고, 자기 자손 밑으로 옮기는 순환은 거부한다.
- **TipTap WYSIWYG 블록 에디터** — 표·체크리스트·이미지·링크 확장과 마크다운 왕복 직렬화, `[[제목]]` 위키 링크를 원자 칩으로 승격한다.
- **버전 히스토리** — 저장마다 자동 스냅샷을 쌓고 목록·미리보기·diff·복원을 제공하며, 복원도 새 버전으로 남아 이력이 끊기지 않는다.
- **권한 필터링 통합 검색** — search-service GraphQL로 제목·본문·폴더·첨부파일명을 검색하고 429·503 재시도를 처리한다.
- **실시간 공동 편집(기능 플래그)** — Yjs 기반 제목·본문 동시 편집, 인증된 presence와 공동 커서, 단절 중 로컬 편집 보존.

MSA_TEMPLATE의 **위키 프론트엔드**. 3개 프론트(`myFront` · `wiki-front` · `alm-front`) 중 하나로,
디자인 시스템(`@chanho/react`·`@chanho/tokens`)을 공유하고 게이트웨이 뒤에서 Keycloak OIDC SSO 체제에 속한다.

- **개발**: Vite dev 서버 `:5174`, 경로 접두어 `/wiki/` (`http://localhost:5174/wiki/`, `--strictPort`)
- **통합 배포**: nginx가 `/wiki/` 경로 아래로 서빙 (`vite.config.ts base`(`VITE_BASE`, 기본 `/wiki/`) → 라우터 basename은 `import.meta.env.BASE_URL`에서 파생, 공개 문서 인스턴스는 `/docs/`)
- **인증 대상**: 프로덕션은 nginx same-origin, dev 백엔드 모드는 `VITE_API_PROXY`/`VITE_API_BASE` → auth-server의 OIDC/JWT 엔드포인트

스토어(`src/features/wiki/store/wikiStore.ts`)가 듀얼모드 경계다. 순수 dev/test는 localStorage 목업,
프로덕션과 API 환경변수를 둔 dev는 wiki-backend·search-service를 사용한다. 화면은 두 모드 모두 같은 async 함수만 호출한다.

---

## 기술 스택

| 영역 | 사용 |
|---|---|
| 빌드/런타임 | Vite 7 · React 19 · TypeScript |
| 라우팅 | react-router 7 데이터 라우터 (`createBrowserRouter`, basename은 Vite base에서 파생 — 편집 화면 이탈 가드 `useBlocker`가 데이터 라우터를 요구한다) |
| 디자인 시스템 | `@chanho/react` 0.19.1 + `@chanho/tokens` 0.8.0 + `@chanho/org-admin` 0.4.0 — GitHub Packages(`@chanho4702/*`)를 pnpm alias로 받는다(`.npmrc` 참고) |
| 에디터 | **TipTap 2.27** — `@tiptap/react` · `starter-kit` · 확장(link, image, table/row/header/cell, task-list/item, placeholder) + `tiptap-markdown`(마크다운 왕복) |
| 공동 편집 | Yjs 13.6 · Hocuspocus Provider 4.6 — 본문·제목 CRDT, 인증 presence, 공동 커서, page+generation 원자 저장 (기능 플래그) |
| 보기 렌더 | react-markdown 10 + remark-gfm 4 (표) · remark-math 6 + KaTeX 0.18 (수식) · mermaid 11 (다이어그램, 지연 로드) |
| 트리 DnD | `@dnd-kit/core` · `sortable` · `utilities` |
| 테스트 | Vitest 3 + Testing Library + jsdom |

UI는 100% `@chanho` 디자인 시스템으로 구성한다 — 타 UI 라이브러리를 쓰지 않는다.

---

## 주요 기능

- **스페이스 다중** — 생성/전환. 키는 자동 대문자·중복 거부.
- **페이지 계층 트리** — `parentId` 트리, 사이드바 접이식(현재 페이지 하이라이트). `@dnd-kit` 드래그로 이동/정렬,
  자기 자손 밑 이동은 순환 검사로 거부(`movePage`).
- **블록 에디터(TipTap WYSIWYG)** — 대형 인라인 제목 + 본문 블록. StarterKit(제목 h1–3·목록·인용·코드블록 등) +
  표·체크리스트(task list)·이미지·링크 확장. 저장 시 본문을 마크다운으로 직렬화하며(`editor/markdown.ts` 왕복),
  파싱 실패 시 원문을 플레인 문단으로 폴백해 편집이 막히지 않는다.
- **위키 링크** — `[[제목]]`을 에디터에서 원자 노드(칩)로 승격(입력 규칙), 존재하지 않는 페이지 제목은
  `.wiki-chip-missing` 데코레이션으로 표시. 보기 화면에서는 내부 링크(존재=`wiki-link`, 부재=생성 링크)로 렌더.
- **페이지 보기** — Breadcrumbs(스페이스→조상→현재), 수정자/수정일, 마크다운 렌더(raw HTML 미렌더 = XSS 방어).
- **버전 히스토리** — 저장마다 자동 스냅샷(스토어 부수효과). 전용 화면 셋(버전 표·이전 버전 보기·두 버전 비교 `DiffView`)에서 복원,
  복원도 새 버전으로 쌓여 히스토리가 끊기지 않는다.
- **코멘트** — 최상위 + 1단 답글, 본인만 수정/삭제, 최상위 삭제 시 답글 연쇄 삭제. 입력칸은 `@` 멘션 자동완성
  (편집기와 같은 저장 문법 `[@이름](user:id)` — 서버가 멘션 알림을 보낸다)과 간단 서식(굵게·코드·링크·목록), 본문은
  마크다운으로 그린다(raw HTML 미렌더). 인라인 댓글도 본인 것은 수정·삭제할 수 있다.
- **빠른 검색·명령 팔레트(⌘K/Ctrl+K)** — 최근 방문·문서 제목 검색·스페이스 이동·명령(새 문서·알림·설정·테마 전환·단축키
  도움말)과 "전체 검색". 편집기 안에서는 열리지 않는다(편집기 Mod-k = 링크). 처음 열 때 지연 로드.
- **로컬 복구본** — 공동 편집이 꺼진 설치에서 입력 중인 제목·본문을 이 브라우저에 임시 저장하고, 다시 들어오면
  "저장 안 된 변경 복구"를 제안한다(서버가 그 뒤 바뀌었으면 경고·비교, 저장은 충돌 화면을 거친다). 7일 만료·최대 20개.
- **긴 목록 "더 보기"** — 트리 넓은 폴더·휴지통·보관·내 작업·라벨 문서·첨부·스페이스 감사는 서버 쪽 단위
  (`X-Next-Cursor`)로 이어 읽고, 옛 호출이 상한에서 잘리면(`X-Truncated`) 안내한다.
- **템플릿** — 코드에 정의된 기본 템플릿 10종(회의록·결정 기록·PRD·회고·프로젝트 계획·주간 보고·
  How-to·트러블슈팅·온보딩·1:1, `lib/builtinTemplates.ts`)과 스페이스 템플릿 CRUD. 기본 템플릿은
  읽기 전용이라 설정에서 스페이스 템플릿으로 복사해 고친다. 본문의 `{{date}}`·`{{author}}`·
  `{{space}}`는 문서를 만들 때 한 번 치환된다(`lib/templateVariables.ts`).
- **제목 검색** — 부분일치(대소문자 무시), 매치의 조상 체인을 유지해 트리 구조 보존.
- **통합 검색** — 상단 검색폼 → `/search?q=`. search-service GraphQL로 제목·본문·폴더·첨부파일명을
  권한 필터링해 검색하고 PAGE/FOLDER/ATTACHMENT 경로, 안전한 하이라이트, 429·503 재시도를 제공한다.
- **검색 설치 옵션(`SEARCH_MODE`)** — 통합 검색(OpenSearch)은 설치 시 끌 수 있고, 끄면 같은 GraphQL
  계약의 위키 자체 검색(라이트)이 대신 답한다. 화면은 계약이 같아 무수정이고, 런타임 플래그
  (`GET /api/platform/features`, `store/platformApi.ts` · 세션 1회 조회)로 달라지는 것은 둘뿐이다:
  색인 관리 메뉴·화면을 감추고, 검색 화면 상단에 라이트라는 안내 한 줄을 띄운다. **조회 실패는
  전부 라이트로 읽는다**(구버전 게이트웨이·로그인 전·공개 문서 인스턴스) — 모르는 상태에서 능력을
  켜면 죽은 화면으로 안내하게 된다.
- **ALM 이슈 스마트 링크** — 본문의 ALM 이슈 링크(`/alm/browse/KEY` 또는 `/alm/projects/{n}/issues?issue=KEY`)를
  보기 화면이 `[타입 아이콘] KEY 제목 [상태 배지]`로 올려 그린다. 본문 단위로 한 번(`GET /api/alm/issues/cards`,
  60초 캐시) 묻고, 없는 키·권한 없음·조회 실패·ALM 미설치(features `products.alm`)는 원래 링크로 남는다.
  저장은 평범한 마크다운 링크다. 슬래시 메뉴 "ALM 이슈"로 키를 넣을 수 있다(ALM 설치 시에만 노출).
- **본문 파일 칩·동영상/오디오** — 이미지가 아닌 첨부를 편집기에 끌어 놓기·붙여넣기·슬래시/삽입 메뉴 "파일 첨부"로
  올리면 본문에 일반 링크 `[파일명](/api/wiki/attachments/{id})`가 들어가고, 편집기·보기 화면이 그 링크를
  `[형식 아이콘] 파일명 크기` 칩으로 올려 그린다(누르면 인증 내려받기). 서버가 재생 가능 형식(`video/mp4`·`video/webm`·
  `audio/mpeg`·`audio/ogg`·`audio/wav`·`audio/mp4`·`audio/webm`)으로 판정한 첨부는 보기 화면이 `<video>`/`<audio controls>`로
  재생한다(자동 재생 없음). 첨부 서빙이 헤더 인증뿐이라 팀 위키는 Blob으로 받고 50 MB를 넘으면 칩으로만 남기며,
  공개 문서 인스턴스는 익명 Range 스트리밍이라 상한이 없다. 새 편집기 노드가 아니라 링크 마크 데코레이션이다.
- **실시간 공동 편집(기능 플래그)** — 제목·본문 Yjs 동시 편집, 인증된 presence·공동 caret, 터치 가능한
  참여자 명단과 연결 상태를 제공한다. 단절 중에는 로컬 편집을 유지하되 서버 재동기화 전 게시를 막고,
  수동 재연결에도 현재 탭의 Yjs snapshot을 이어 붙인다.
- **수식(LaTeX)** — 블록 `$$`(세 줄)과 한 줄 `$$…$$`(인라인)를 보기에서 KaTeX로 조판한다(remark-math + rehype-katex).
  홑 `$`는 수식이 아니라 글자다 — "$5 에서 $10" 같은 가격 표기를 지키기 위해서다.
  편집 화면에서는 문단 전체가 `$$ … $$`인 한 줄 블록 수식만 미리보기 블록(설정 팝오버로 LaTeX 편집)이 되고, 나머지 `$` 문법은 텍스트로 남는다.
- **Mermaid 다이어그램** — 언어가 `mermaid`인 코드 블록을 보기에서 SVG 다이어그램으로 그린다. 라이브러리는
  다이어그램이 있는 문서에서만 지연 로드하고, 문법 오류면 오류 문구와 원문 코드 블록으로 폴백한다.
- **콘텐츠 매크로** — `::pages-by-label[라벨]`(라벨이 붙은 문서 목록)과 `::recently-updated{limit=N}`
  (스페이스 최근 업데이트, 기본 5·최대 20). 둘 다 보기에서 스토어로 조회해 제목 링크와 수정일을 그린다.
- **편집기 라이브 매크로(WIKI-1)** — 목차·라벨별 목록·최근 업데이트·속성 보고서·발췌 포함·블록 수식은 편집기 안에서도
  보기와 같은 미리보기 블록으로 보인다(호버 프레임·선택 시 편집/복제/삭제 툴바·설정 팝오버, 슬래시로 넣으면 설정이 바로 열림).
  `:status[..]{.색}`은 인라인 배지 노드(텍스트·5색·문서 안 상태 추천). 저장 문법은 그대로다 — 원문 형태(이스케이프 포함)를
  기억해 손대지 않은 블록은 바이트 그대로 되쓴다. 패널 안에서는 종류 전환 툴바가 뜬다.
- **삽입 메뉴** — 슬래시 메뉴·요소 브라우저(툴바 +)는 그룹·아이콘 타일 행·한영 별칭·초성 검색·최근 사용 5개를 공유하고,
  공백 검색어를 허용한다(0건에서 공백이면 닫힘, 한글 조합 중 Enter 무시). 링크(Ctrl+K)·이미지 URL·ALM 이슈 입력은 인라인 팝오버,
  편집 화면 확인은 DS ConfirmDialog다(브라우저 prompt/confirm 없음).
- **다크 모드 토글**, **미저장 이탈 가드**(`beforeunload` + 취소 confirm).

목업 데이터는 localStorage `wiki.v1`(손상 시 시드 재생성), 프로덕션 데이터는 각 백엔드 서비스가 정본이다.

---

## 빠른 시작

```bash
GH_PACKAGES_TOKEN=$(gh auth token) pnpm install   # 디자인 시스템은 GitHub Packages(`.npmrc` 참고)
pnpm dev         # vite dev 서버
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint . (훅 규칙 + typescript-eslint 권장)
pnpm test        # vitest run
pnpm build       # vite build
```

`scripts` 정의는 `dev` / `typecheck` / `lint` / `test` / `test:collaboration-live`(실 collaboration-service에 붙는 공동 편집 라이브 테스트) / `build`다.
루트 원커맨드(`scripts\dev-up.ps1`)는 이 앱을 `pnpm dev --port 5174 --strictPort`로 띄운다 → `http://localhost:5174/wiki/`.

---

## 환경변수

| 변수 | 용도 |
|---|---|
| `VITE_API_BASE` | 백엔드 직접 오리진. 프로덕션은 nginx same-origin이라 빈 문자열을 사용한다. |
| `VITE_API_PROXY` | dev에서 Vite same-origin 프록시와 백엔드 모드를 함께 켠다. 미설정 dev/test는 목업 모드다. |
| `VITE_ALM_DEV_ORIGIN` | dev 서버 전용 — `/alm/...`(제품 전환·스마트 링크)을 넘길 ALM dev 서버 오리진. 기본 `http://localhost:5175`. 운영은 nginx 단일 오리진이라 쓰지 않는다. |
| `VITE_WIKI_COLLABORATION_ENABLED` | `true`면 수정 화면의 ticket 기반 WebSocket 세션·presence UX를 켠다. 공유 문서 초기화/편집기 결합 전까지 기본 `false`. |

`.env.example`을 복사해 로컬 `.env`를 만들 수 있다. 실제 `.env`는 git에서 제외하며,
아무 변수도 설정하지 않으면 localStorage 목업 모드로 동작한다.

---

## 인증 / SSO 흐름

로그인 게이트는 `src/auth/`에 있으며 **프로덕션 또는 백엔드 모드 dev에서 활성**된다. 순수 목업 dev/vitest만
게이트를 꺼 네트워크 없이 동작한다.

1. **부트스트랩** (`AuthGate`) — 마운트 시 RT 쿠키로 silent refresh(`POST /api/auth/refresh`)를 시도.
   - 성공 → `GET /api/me`로 사용자를 받고 앱을 렌더.
   - 실패 → 돌아올 경로를 `post_login_redirect` 쿠키에 심고, `{VITE_API_BASE}/oauth2/authorization/keycloak`로
     리다이렉트(Keycloak SSO 세션이 살아 있으면 무프롬프트 왕복). 구글 직행은 `?kc_idp_hint=google`.
2. **토큰 취급** (`createAuthClient`) — AT는 인스턴스 메모리에만, RT는 백엔드 HttpOnly 쿠키.
   `apiFetch`는 Authorization 헤더를 자동 첨부하고 401이면 1회 refresh 후 재시도한다.
   동시 refresh는 in-flight dedup으로 1요청으로 합쳐 RT 회전/재사용 오탐(StrictMode 이중 실행)을 막는다.
3. **로그아웃** — 백채널(`POST /api/auth/logout`)로 서버가 Keycloak 세션(end_session)과 RT 쿠키를 정리하고,
   프론트는 메모리 AT만 비운 뒤 `/`로 이동한다.

계약 타입은 `src/auth/types.ts`(`AppUser`는 `GET /api/me` 응답과 1:1) 참조.

---

## 구조

```
src/
├── app/                  # main.tsx(AuthGate·createBrowserRouter), App.tsx(라우트 트리), OrgAccountGate, theme.ts,
│                         # app.css, App.w*-*.test.tsx(기능 묶음별 통합 테스트)·testUtils.tsx(renderApp 하네스)
├── auth/                 # client.ts(createAuthClient), AuthGate.tsx(useAuth), returnTo.ts, types.ts
├── features/wiki/
│   ├── pages/            # 화면(라우트 단위) — 홈·디렉토리·스페이스 개요·보기·편집·히스토리·폴더·블로그·라벨·
│   │                     # 휴지통·보관함·검색·설정·사람·알림·관리(검색 색인·조직·감사·이관)
│   ├── components/       # 셸(AppShell·GlobalSidebar)·트리·대화상자·보기 렌더(MarkdownView)·댓글·첨부·스켈레톤 등
│   ├── editor/           # WikiEditor, 마크다운 왕복(markdown.ts), extensions/(스키마 단일 원천 base.ts),
│   │                     # collaboration/(ticket 세션·presence) — 규약은 editor/CLAUDE.md
│   ├── lib/              # 화면 보조 모듈·훅(useLoad·useConfirm 등)과 UI 프리퍼런스(사이드바·별표·방문 기록)
│   └── store/            # wikiStore.ts(듀얼모드 파사드) · api/*(백엔드 어댑터) · mock/*(목업) · mapping.ts ·
│                         # model/*·types.ts — 계약은 store/CLAUDE.md
└── mock/                 # seed.ts, users.ts(목업 시드)
```

---

## 라우트 (`App.tsx`, basename = Vite base)

| 경로 | 화면 | 비고 |
|---|---|---|
| `/home` | `HomePage` | 글로벌 홈 — 이어서 작업(최근 방문)·스페이스 카드(별표 우선)·피드(최근 업데이트/팔로잉/인기 필 토글, `?feed=`로 유지, 공개 문서는 팔로잉 없음) |
| `/spaces` | `SpaceDirectoryPage` | 모든 스페이스 |
| `/search?q=<query>&page=<n>` | `SearchPage` | 통합 검색, page는 1부터 |
| `/spaces/:spaceId` | `SpaceIndexPage` | 스페이스 개요 |
| `/spaces/:spaceId/pages/new` | `PageEditPage` (생성) | 쿼리 `?parent=<id>`, `?title=<프리필>` |
| `/spaces/:spaceId/pages/:pageId` | `PageViewPage` | 스페이스 URL 불일치 시 실제 스페이스로 redirect |
| `/spaces/:spaceId/pages/:pageId/edit` | `PageEditPage` (수정) | |
| `/spaces/:spaceId/pages/:pageId/history` | `PageHistoryPage` | 버전 표 — 2개까지 선택해 비교, 행에서 복원 |
| `/spaces/:spaceId/pages/:pageId/history/:version` | `PageVersionPage` | 이전 버전 보기(`:version`은 버전 번호) |
| `/spaces/:spaceId/pages/:pageId/history/compare?from=&to=` | `PageCompareVersionsPage` | 두 버전 비교(`from`>`to`면 바꿔서 표시) |
| `/spaces/:spaceId/folder/:folderId` | `FolderPage` | 폴더 자식 목록 |
| `/people/:userId` | `PeoplePage` | 사람 프로필(F-07) — 이름·이메일·팀(org-service)·최근 작업한 문서(볼 수 있는 것만). @멘션·작성자 이름·아바타의 호버 카드 "프로필 보기"와 사용자 메뉴의 내 이름이 온다. 공개 문서 인스턴스에는 없다 |
| `*` | 첫 스페이스로 `Navigate` | 스페이스가 하나도 없으면 `EmptySpaces` |

### 관리 화면 (`/admin/*`, 전역 관리자 전용 — 서버가 판정)

| 경로 | 화면 | 비고 |
|---|---|---|
| `/admin/org/*` | `OrgAdminPage` → `@chanho/org-admin` | 사용자·초대·팀·전역 역할·승인 대기 (공용 패키지) |
| `/admin/teams` | → `/admin/org/teams` 리다이렉트 | 옛 팀 관리 경로 |
| `/admin/search` | `SearchAdminPage` | 검색 색인 현황·재색인 (라이트 설치에서는 "옵션이 꺼져 있습니다" 안내) |
| `/admin/audit` | `SpaceAuditAdminPage` | 스페이스 삭제 기록 |
| `/admin/migrations` | `MigrationsAdminPage` | 컨플루언스 DC 이관 — 연결 확인·새 잡·잡 목록 |
| `/admin/migrations/:jobId` | `MigrationJobPage` | 잡 상세 — 발견/시작/취소·진행률(5초 폴링)·손실 보고서·데드레터 |

관리 화면은 메뉴(⚙ 드롭다운)에서 전역 관리자에게만 보이고, 주소를 직접 쳐도 화면이 스스로
"관리할 수 없습니다"를 보여준다. **전역 관리자 판정의 근거는 `GET /api/org/me`의
`globalRoles`에 `"ADMIN"`이 있는지 하나뿐이다**(스토어 `getOrgMe`) — 전에는 관리자 전용
엔드포인트를 찔러 성공 여부로 판단했는데, 그러면 그 서비스의 장애가 "관리자가 아님"으로
둔갑했다.

`/admin/org/*`의 화면은 이 리포가 아니라 공용 패키지 `@chanho/org-admin`에 있다(wiki·ALM 공용).
위키는 인증 fetch(`orgApiFetch`)·현재 사용자·스페이스 이름 풀이(`resolveResource`)만 넘긴다.
계정 상태가 정상이 아닌 로그인(`PENDING`·`SUSPENDED`·`DEACTIVATED`)은 `OrgAccountGate`가 셸 대신
안내 한 장만 그린다 — 승인 대기는 공용 패키지 화면, 정지·비활성은 위키가 직접 그린다(ALM과 같은
문구). `/api/org/me`를 여기서 한 번만 읽어 승인 대기 화면에 그대로 넘기고, 조회가 실패하면 앱을
열지 않는다(fail-closed). 로그인 게이트가 켜진 인스턴스에서만 동작한다.

---

## 관련 문서

- [wiki-backend](https://github.com/chanho4702/wiki-backend) — REST·권한·이벤트·색인용 gRPC 계약
- [Chanho Design System](https://github.com/chanho4702/design-system) — 토큰과 UI 컴포넌트
- [`docs/roadmap`](docs/roadmap/) — 기능 로드맵과 저장 포맷 결정
- [`docs/backend`](docs/backend/) — 프론트 store와 백엔드 API 매핑
