import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import { __resetForTest } from "../features/wiki/store/wikiStore";
import appCss from "./app.css?raw";
// 라우트 청크의 첫 로딩 시간 대신 탐색 전환·포커스 동작을 검증한다(testUtils의 에디터와 같은 방식).
import "../features/wiki/pages/PageViewPage";

function mockCompactViewport() {
  const listeners = new Set<() => void>();
  const media = {
    matches: true,
    media: "(max-width: 700px)",
    addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", (query: string) =>
    query === media.media ? media : { ...media, matches: false },
  );
  return (compact: boolean) => {
    act(() => {
      media.matches = compact;
      listeners.forEach((listener) => listener());
    });
  };
}

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
});

afterEach(() => vi.unstubAllGlobals());

describe("좁은 화면의 글로벌 탐색", () => {
  it("넓은 화면의 전역 검색이 중앙 슬롯의 남는 폭을 사용한다", () => {
    // jsdom은 실제 flex 폭을 계산하지 않으므로 DS direct-child 규칙을 이기는 앱 규칙을 소스로 검증한다.
    expect(appCss).toMatch(
      /@media \(min-width: 701px\)[\s\S]*?\.wiki-layout > header > div:has\(> \.wiki-global-search\) > \.wiki-global-search\s*\{[\s\S]*?flex:\s*1 1 20rem;/,
    );
  });

  it("본문으로 시작하고 모바일 토글 후에도 데스크톱의 펼침·너비 설정을 유지한다", async () => {
    const resize = mockCompactViewport();
    localStorage.setItem("wiki.ui.sidebar.width", "340");
    const user = userEvent.setup();
    renderApp("/spaces/sp1");

    await screen.findByRole("heading", { name: "개발 위키", level: 1 });
    const toggle = screen.getByRole("button", { name: "사이드바 토글" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    await user.click(toggle);
    await screen.findByRole("navigation", { name: "페이지 트리" });
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
    await user.click(toggle);
    expect(screen.getByRole("main")).toBeVisible();
    expect(toggle).toHaveFocus();
    expect(localStorage.getItem("wiki.ui.sidebar.collapsed")).toBeNull();
    expect(localStorage.getItem("wiki.ui.sidebar.width")).toBe("340");

    resize(false);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByRole("complementary")).toHaveStyle({ width: "340px" });
  });

  it("탐색에서 문서를 열면 본문으로 전환하고 포커스를 이동한다", async () => {
    mockCompactViewport();
    const user = userEvent.setup();
    renderApp("/spaces/sp1");
    await screen.findByRole("heading", { name: "개발 위키", level: 1 });

    const toggle = screen.getByRole("button", { name: "사이드바 토글" });
    await user.click(toggle);
    const tree = await screen.findByRole("navigation", { name: "페이지 트리" });
    await user.click(within(tree).getByRole("link", { name: "시작하기" }));

    await screen.findByRole("heading", { name: "시작하기", level: 1 });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
  });

  it("데스크톱 접힘을 저장한 경우 모바일에서 펼쳐도 넓은 화면으로 돌아오면 접힘을 유지한다", async () => {
    const resize = mockCompactViewport();
    localStorage.setItem("wiki.ui.sidebar.collapsed", "1");
    const user = userEvent.setup();
    renderApp("/spaces/sp1");
    await screen.findByRole("heading", { name: "개발 위키", level: 1 });

    const toggle = screen.getByRole("button", { name: "사이드바 토글" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    resize(false);

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("main")).toBeVisible();
    expect(localStorage.getItem("wiki.ui.sidebar.collapsed")).toBe("1");
  });

  it("현재 문서를 다시 선택해도 탐색을 닫고 본문으로 돌아온다", async () => {
    mockCompactViewport();
    const user = userEvent.setup();
    renderApp("/spaces/sp1/pages/pg1");
    await screen.findByRole("heading", { name: "시작하기", level: 1 });

    const toggle = screen.getByRole("button", { name: "사이드바 토글" });
    await user.click(toggle);
    const tree = await screen.findByRole("navigation", { name: "페이지 트리" });
    await user.click(within(tree).getByRole("link", { name: "시작하기" }));

    await waitFor(() => expect(toggle).toHaveAttribute("aria-expanded", "false"));
    expect(screen.getByRole("main")).toHaveFocus();
  });
});

describe("상단바 제품 전환", () => {
  it("좌상단은 WorkPage 제품 전환이고, 설치된 제품만 메뉴에 나온다", async () => {
    const user = userEvent.setup();
    renderApp("/home");
    // 첫 프레임은 셸 스켈레톤(전환 없는 워드마크)이라 버튼이 나타날 때까지 기다린다
    const switcher = await screen.findByRole("button", { name: "제품 전환 — 현재 WorkPage" });
    const banner = screen.getByRole("banner");
    expect(banner).toContainElement(switcher);
    expect(banner).not.toHaveTextContent("WIKI");

    await user.click(switcher);
    // 목업 기능 플래그는 전 제품 설치 — WorkTrack·WorkMate가 ALM 쪽 주소로 붙는다(게시판은 전환 대상 아님)
    const work = await screen.findByRole("menuitem", { name: /WorkPage/ });
    expect(work).toHaveAttribute("href", "/home");
    expect(screen.getByRole("menuitem", { name: /WorkTrack/ })).toHaveAttribute("href", "/alm/home");
    expect(screen.getByRole("menuitem", { name: /WorkMate/ })).toHaveAttribute("href", "/alm/projects");

    // 현재 제품을 다시 고르면 페이지를 새로 읽지 않고 라우터로 홈에 간다
    await user.click(work);
    expect(await screen.findByRole("heading", { name: "홈", level: 1 })).toBeInTheDocument();
  });

  it("현재 제품을 Ctrl/Cmd로 누르면 가로채지 않는다 — 새 탭 열기는 링크에 맡긴다", async () => {
    const user = userEvent.setup();
    renderApp("/spaces");
    await user.click(await screen.findByRole("button", { name: "제품 전환 — 현재 WorkPage" }));
    const work = await screen.findByRole("menuitem", { name: /WorkPage/ });

    // fireEvent는 preventDefault되면 false를 돌려준다
    expect(fireEvent.click(work, { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(work, { metaKey: true })).toBe(true);
    expect(screen.queryByRole("heading", { name: "홈", level: 1 })).not.toBeInTheDocument();
  });

  it("공개 문서 인스턴스는 전환 없이 워드마크 홈 링크만 둔다", async () => {
    renderApp("/home", { readOnly: true });
    const home = await screen.findByRole("link", { name: "WorkPage 홈" });
    expect(screen.getByRole("banner")).toContainElement(home);
    expect(home).toHaveAttribute("href", "/home");
    expect(within(home).getByRole("img", { name: "WorkPage" })).toHaveClass("wiki-brand-logo");
    expect(screen.queryByRole("button", { name: /제품 전환/ })).not.toBeInTheDocument();
  });
});
