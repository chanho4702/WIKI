import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import * as wikiStore from "../features/wiki/store/wikiStore";
import { __resetForTest } from "../features/wiki/store/wikiStore";
import { createSeedData } from "../mock/seed";

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
});

describe("W9 홈 대시보드(/home)", () => {
  it("최근 방문이 없으면 '이어서 작업' EmptyState를 보여준다", async () => {
    localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
    renderApp("/home");

    expect(
      await screen.findByRole("heading", { name: "마지막 작업하던 곳에서 다시 시작" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "최근 방문한 페이지가 없습니다" }),
    ).toBeInTheDocument();
  });

  it("최근 방문 로그가 있으면 카드로 보여주고, 클릭하면 그 페이지로 이동한다", async () => {
    const user = userEvent.setup();
    localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
    localStorage.setItem(
      "wiki.ui.recentVisits",
      JSON.stringify([{ id: "pg1", at: "2026-07-20T00:00:00.000Z" }]),
    );
    renderApp("/home");

    const section = await screen.findByRole("region", { name: "이어서 작업" });
    const card = await within(section).findByRole("button", { name: /시작하기/ });
    await user.click(card);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/spaces/sp1/pages/pg1");
    });
  });

  it("페이지를 보면 방문 로그가 쌓여 홈의 '이어서 작업'에 나타난다", async () => {
    localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
    // 페이지 조회 → recordVisit 부수효과로 localStorage에 방문 기록
    const view = renderApp("/spaces/sp1/pages/pg1");
    await screen.findByRole("heading", { level: 1, name: "시작하기" });
    view.unmount();

    renderApp("/home");
    const section = await screen.findByRole("region", { name: "이어서 작업" });
    expect(await within(section).findByRole("button", { name: /시작하기/ })).toBeInTheDocument();
  });
  it("스페이스 섹션에 스페이스 카드가 있고, 누르면 그 스페이스로 간다 — 방문 기록 없는 첫 사용자의 진입점", async () => {
    const user = userEvent.setup();
    localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
    renderApp("/home");

    const section = await screen.findByRole("region", { name: "스페이스" });
    expect(within(section).getByRole("link", { name: "모든 스페이스 보기" })).toHaveAttribute(
      "href",
      "/spaces",
    );
    // 섹션은 스페이스를 받기 전에도 카드 자리(스켈레톤)와 함께 먼저 그려진다 — 카드는 기다려서 찾는다
    await user.click(await within(section).findByRole("button", { name: "개발 위키 (DEV)" }));
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/spaces/sp1");
    });
  });

  it("새 소식 섹션(기본 피드 최근 업데이트)이 전체 스페이스의 문서를 최신순으로 보여주고 스페이스 이름을 함께 단다", async () => {
    localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
    renderApp("/home");

    const section = await screen.findByRole("region", { name: "새 소식" });
    expect(within(section).getByRole("heading", { level: 2, name: "새 소식" })).toBeInTheDocument();
    const links = await within(section).findAllByRole("link");
    // 시드에서 updatedAt이 가장 늦은 문서(시작하기)가 맨 앞
    expect(links[0]).toHaveTextContent("시작하기");
    expect(links[0]).toHaveAttribute("href", "/spaces/sp1/pages/pg1");
    expect(within(section).getAllByText("개발 위키", { exact: false }).length).toBeGreaterThan(0);
  });
});

describe("홈 인사말 — 셸의 현재 사용자 공유", () => {
  afterEach(() => vi.restoreAllMocks());

  it("인사말 이름은 셸이 읽은 사용자다 — 홈에 다시 와도 /api/me를 또 부르지 않는다", async () => {
    const user = userEvent.setup();
    const getCurrentUser = vi.spyOn(wikiStore, "getCurrentUser");
    renderApp("/home");

    await waitFor(() => expect(document.querySelector(".home-eyebrow")).toHaveTextContent(/^김찬호 · /));
    expect(getCurrentUser).toHaveBeenCalledTimes(1);

    // 다른 화면에 갔다가 홈으로 돌아온다
    await user.click(screen.getAllByRole("link", { name: /스페이스/ })[0]);
    await user.click(await screen.findByRole("link", { name: "홈" }));
    await waitFor(() => expect(document.querySelector(".home-eyebrow")).toHaveTextContent(/^김찬호 · /));
    expect(getCurrentUser).toHaveBeenCalledTimes(1);
  });
});
