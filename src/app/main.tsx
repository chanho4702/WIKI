// 서체 — 토큰의 family 'Pretendard Variable'을 채운다. DS는 글꼴을 배포하지 않아 앱이 싣는다. 온프렘이라
// 외부 CDN 대신 woff2를 번들에 넣고, dynamic-subset이라 화면에 쓰인 글자의 조각만 내려받는다(OFL-1.1).
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@chanho/tokens/css";
import "@chanho/react/styles.css";
// 공용 조직 관리 화면(U4) — 패키지가 자기 스타일을 함께 싣지 않는다(호스트가 순서를 정한다)
import "@chanho/org-admin/styles.css";
// KaTeX 기본 스타일(W27-2) — 수식 조판은 이 CSS 없이는 겹쳐 보인다. 폰트는 Vite가 함께 번들한다.
import "katex/dist/katex.min.css";
import "./app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createBrowserRouter } from "react-router";
import { ToastProvider } from "@chanho/react";
import { App } from "./App";
import { initTheme } from "./theme";
import { AuthGate } from "../auth/AuthGate";
import { ReadOnlyProvider } from "../features/wiki/lib/readOnly";
import { OrgAccountGate } from "./OrgAccountGate";

// 렌더 전에 저장된 테마를 적용해 첫 페인트 깜빡임을 막는다
initTheme();

/**
 * 라우터 basename은 Vite base에서 파생한다 — 전에는 "/wiki"가 하드코딩돼 있어 base만 바꾸면
 * 자산은 새 경로에서 오는데 라우팅은 옛 경로를 기대하는 상태가 될 수 있었다(설계 §2.2).
 */
const basename = import.meta.env.BASE_URL.replace(/\/+$/, "");

/**
 * 데이터 라우터(W-17) — 편집 화면의 앱 안 이탈 가드(`useBlocker`)는 데이터 라우터에서만 동작한다.
 * 라우트 트리는 App의 선언형 `<Routes>`가 그대로 갖고, 여기서는 모든 경로를 App 하나로 보낸다
 * (스페이스 목록을 먼저 받아야 리다이렉트 대상이 정해지므로 라우트 정의를 모듈 최상위로 끌어올리지 않는다).
 */
const router = createBrowserRouter([{ path: "*", element: <App /> }], { basename });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <AuthGate>
        <ReadOnlyProvider>
          {/* 승인 대기·정지·비활성 계정은 셸 대신 안내 한 장만 본다(U4) — 라우터 바깥이라 어느 경로로 들어와도 같다 */}
          <OrgAccountGate>
            <RouterProvider router={router} />
          </OrgAccountGate>
        </ReadOnlyProvider>
      </AuthGate>
    </ToastProvider>
  </StrictMode>,
);
