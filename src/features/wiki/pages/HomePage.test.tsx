import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { HomePage } from "./HomePage";
import * as store from "../store/wikiStore";
import { createSeedData } from "../../../mock/seed";

beforeEach(() => {
  localStorage.clear();
  store.__resetForTest();
  localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
});

afterEach(() => vi.restoreAllMocks());

function renderHome() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );
}

/**
 * 홈은 자기 몫의 스페이스 목록을 따로 읽는다(셸이 읽은 것과 별개 — "이어서 작업" 하이드레이트용).
 * 그 호출이 거부되면(정지된 계정의 403, 권한 서비스 503) 사유를 그대로 보여야 한다 —
 * 삼키면 스켈레톤이 영원히 돌거나 "최근 방문한 페이지가 없습니다"라는 거짓 빈 상태가 된다.
 */
describe("홈 로드 실패", () => {
  it("스페이스 조회가 거부되면 사유를 그대로 보여준다", async () => {
    vi.spyOn(store, "listSpaces").mockRejectedValue(new Error("정지된 계정입니다"));
    renderHome();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("정지된 계정입니다");
    expect(screen.queryByRole("status")).not.toBeInTheDocument(); // 스켈레톤이 계속 돌면 안 된다
    expect(
      screen.queryByRole("heading", { name: "최근 방문한 페이지가 없습니다" }),
    ).not.toBeInTheDocument();
  });

  it("다시 시도가 성공하면 홈을 그린다", async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(store, "listSpaces").mockRejectedValueOnce(new Error("정지된 계정입니다"));
    renderHome();
    await screen.findByRole("alert");

    spy.mockRestore();
    await user.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(
      await screen.findByRole("heading", { name: "마지막 작업하던 곳에서 다시 시작" }),
    ).toBeInTheDocument();
  });
});

/*
 * W-13 — 홈이 스페이스 수만큼 요청을 한꺼번에 띄우고, "이어서 작업" 카드마다 본문 포함 getPage를 보냈다.
 */
describe("홈 요청 팬아웃(W-13)", () => {
  it("서버 방문 원장이 있으면 그것 한 번으로 카드를 그리고 본문(getPage)을 읽지 않는다", async () => {
    localStorage.setItem("wiki.ui.recentVisits", JSON.stringify([{ id: "pg2", at: new Date().toISOString() }]));
    vi.spyOn(store, "listRecentPages").mockResolvedValue([
      { id: "pg2", spaceId: "sp1", spaceName: "개발", title: "팀 규칙", icon: null, type: "page" },
    ]);
    const getPage = vi.spyOn(store, "getPage");
    renderHome();

    expect(await screen.findByRole("button", { name: /팀 규칙/ })).toBeInTheDocument();
    expect(getPage).not.toHaveBeenCalled();
  });

  it("교차 스페이스 최근 피드가 있으면 스페이스마다 묻지 않고 한 요청으로 그린다", async () => {
    const perSpace = vi.spyOn(store, "listRecentlyUpdated");
    const feed = vi.spyOn(store, "listRecentFeed").mockResolvedValue([{
      id: "pgX",
      spaceId: "sp1",
      spaceName: "엔지니어링",
      title: "교차 스페이스 최근 문서",
      icon: null,
      type: "page",
      status: "published",
      updatedAt: new Date().toISOString(),
      updatedBy: null,
      viewCount: 0,
    }]);
    renderHome();

    expect(await screen.findByRole("link", { name: "교차 스페이스 최근 문서" })).toHaveAttribute(
      "href",
      "/spaces/sp1/pages/pgX",
    );
    expect(feed).toHaveBeenCalledWith(8);
    expect(perSpace).not.toHaveBeenCalled();
  });

  it("교차 피드가 401/403/5xx로 실패하면 스페이스별로 삼키지 않고 오류와 다시 시도를 보인다", async () => {
    const perSpace = vi.spyOn(store, "listRecentlyUpdated");
    const feed = vi.spyOn(store, "listRecentFeed").mockRejectedValueOnce(new Error("권한 서비스를 사용할 수 없습니다"));
    renderHome();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("최근 업데이트를 불러오지 못했습니다: 권한 서비스를 사용할 수 없습니다");
    expect(screen.queryByText("아직 업데이트된 문서가 없습니다.")).not.toBeInTheDocument();
    expect(perSpace).not.toHaveBeenCalled();

    feed.mockResolvedValueOnce([]);
    await userEvent.setup().click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("아직 업데이트된 문서가 없습니다.")).toBeInTheDocument();
  });

  it("폴백에서 모든 스페이스가 실패하면 빈 피드가 아니라 오류다", async () => {
    vi.spyOn(store, "listRecentFeed").mockResolvedValue(null);
    vi.spyOn(store, "listRecentlyUpdated").mockRejectedValue(new Error("정지된 계정입니다"));
    renderHome();

    expect(await screen.findByRole("alert")).toHaveTextContent("최근 업데이트를 불러오지 못했습니다: 정지된 계정입니다");
    expect(screen.queryByText("아직 업데이트된 문서가 없습니다.")).not.toBeInTheDocument();
  });

  it("옛 서버(교차 피드 404)면 스페이스별로 되돌아가되 동시에 4개까지만 묻는다", async () => {
    vi.spyOn(store, "listRecentFeed").mockResolvedValue(null);
    const seed = createSeedData();
    const many = Array.from({ length: 12 }, (_, i) => ({ ...seed.spaces[0], id: `bulk${i}`, key: `B${i}`, name: `스페이스 ${i}` }));
    localStorage.setItem("wiki.v1", JSON.stringify({ ...seed, spaces: [...seed.spaces, ...many] }));
    store.__resetForTest();
    let running = 0;
    let peak = 0;
    let calls = 0;
    vi.spyOn(store, "listRecentlyUpdated").mockImplementation(async () => {
      calls++;
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return [];
    });
    renderHome();

    await vi.waitFor(() => expect(calls).toBe(seed.spaces.length + many.length), { timeout: 10000 });
    expect(peak).toBeLessThanOrEqual(4);
  });
});

describe("이어서 작업 카드 제목", () => {
  it("두 줄 클램프가 한 줄 말줄임(.wiki-truncate)에 덮이지 않고, 세로로 넘칠 때만 툴팁을 단다", async () => {
    const LONG = "작업 보고서 — 2026-12 위키 리디자인 교차 리뷰 반영과 배포 결과 정리";
    localStorage.setItem("wiki.ui.recentVisits", JSON.stringify([{ id: "pg2", at: new Date().toISOString() }]));
    vi.spyOn(store, "listRecentPages").mockResolvedValue([
      { id: "pg2", spaceId: "sp1", spaceName: "개발", title: LONG, icon: null, type: "page" },
    ]);
    renderHome();

    const card = await screen.findByRole("button", { name: new RegExp(LONG) });
    const title = card.querySelector<HTMLElement>(".home-resume-title")!;
    expect(title).toHaveTextContent(LONG);
    expect(title).not.toHaveClass("wiki-truncate");

    Object.defineProperty(title, "scrollHeight", { value: 72, configurable: true });
    Object.defineProperty(title, "clientHeight", { value: 40, configurable: true });
    await userEvent.hover(title);
    expect(title).toHaveAttribute("title", LONG);
  });
});

describe("홈 인사말", () => {
  it("현재 사용자를 직접 다시 묻지 않는다 — 셸이 읽은 값을 공유한다", async () => {
    const getCurrentUser = vi.spyOn(store, "getCurrentUser");
    renderHome();
    await screen.findByRole("heading", { name: "마지막 작업하던 곳에서 다시 시작" });
    expect(getCurrentUser).not.toHaveBeenCalled();
  });
});
