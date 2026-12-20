import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import * as store from "../features/wiki/store/wikiStore";
import { __resetForTest } from "../features/wiki/store/wikiStore";
import { createSeedData } from "../mock/seed";
import type { AuditEntry, Page } from "../features/wiki/store/types";

/**
 * 목록 쪽 헤더 소비(WIKI-4) — 휴지통·라벨·사이드바 트리가 첫 쪽만 읽고 "더 보기"로 끝까지 닿는다.
 * 목업은 백엔드 ListSlice와 같은 계약(기본 쪽 크기·커서)을 흉내 낸다.
 */
const T = "2026-12-01T00:00:00.000Z";

function page(id: string, title: string, extra: Partial<Page> = {}): Page {
  return {
    id, spaceId: "sp1", parentId: null, title, body: "", position: 100, type: "page", status: "published",
    version: 1, createdAt: T, createdBy: "u1", updatedAt: T, updatedBy: "u1", ...extra,
  };
}

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
});
afterEach(() => vi.restoreAllMocks());

describe("휴지통 더 보기", () => {
  it("50개씩 읽고 더 보기로 나머지를 붙인다 — 비우기 확인은 개수를 단정하지 않는다", async () => {
    const user = userEvent.setup();
    const seed = createSeedData();
    seed.trash = Array.from({ length: 55 }, (_, i) => ({
      page: page(`tr${i}`, `버린 문서 ${String(i).padStart(2, "0")}`),
      // 최근 버린 것이 먼저 — 0번이 가장 최근
      deletedAt: new Date(Date.UTC(2026, 11, 1, 0, 59 - i)).toISOString(),
      deletedBy: "u1",
      root: true,
      versions: [],
      comments: [],
    }));
    localStorage.setItem("wiki.v1", JSON.stringify(seed));
    __resetForTest();
    renderApp("/spaces/sp1/trash");

    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(51); // 머리 행 + 50
    expect(within(table).queryByText("버린 문서 54")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "휴지통 비우기" }));
    expect(await screen.findByText("휴지통의 모든 항목을 영구 삭제할까요?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "취소" }));

    await user.click(screen.getByRole("button", { name: "더 보기" }));
    expect(await within(table).findByText("버린 문서 54")).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(56);
    expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
  });
});

describe("휴지통 비우기 확인은 목록 범위를 속이지 않는다(재검증 반영)", () => {
  it("덜 읽은 휴지통에서 한 건을 지운 뒤 다시 읽기가 늦거나 실패해도 개수를 말하지 않고, 다시 읽는 동안 비우기를 막는다", async () => {
    const user = userEvent.setup();
    const seed = createSeedData();
    seed.trash = Array.from({ length: 55 }, (_, i) => ({
      page: page(`tr${i}`, `버린 문서 ${String(i).padStart(2, "0")}`),
      deletedAt: new Date(Date.UTC(2026, 11, 1, 0, 59 - i)).toISOString(),
      deletedBy: "u1",
      root: true,
      versions: [],
      comments: [],
    }));
    localStorage.setItem("wiki.v1", JSON.stringify(seed));
    __resetForTest();
    renderApp("/spaces/sp1/trash");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(51);

    // 지운 뒤의 다시 읽기를 붙잡았다가 실패시킨다
    let fail!: (reason: unknown) => void;
    vi.spyOn(store, "listTrashSlice").mockImplementation(
      () => new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    await user.click(within(table).getAllByRole("button", { name: "영구 삭제" })[0]);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "영구 삭제" }));

    const empty = await screen.findByRole("button", { name: "휴지통 비우기" });
    await vi.waitFor(() => expect(empty).toBeDisabled());
    fail(new Error("일시적으로 읽지 못했습니다"));
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "휴지통 비우기" })).toBeEnabled());

    await user.click(screen.getByRole("button", { name: "휴지통 비우기" }));
    expect(await screen.findByText("휴지통의 모든 항목을 영구 삭제할까요?")).toBeInTheDocument();
    expect(screen.queryByText(/휴지통의 \d+개 항목을/)).not.toBeInTheDocument();
  });
});

describe("라벨 문서 더 보기", () => {
  it("100개 넘게 붙은 라벨은 더 보기로 이어 읽는다", async () => {
    const user = userEvent.setup();
    const seed = createSeedData();
    for (let i = 0; i < 105; i++) {
      seed.pages.push(page(`lb${i}`, `라벨 문서 ${i}`, { position: 200 + i }));
      seed.labels = { ...(seed.labels ?? {}), [`lb${i}`]: ["대량"] };
    }
    localStorage.setItem("wiki.v1", JSON.stringify(seed));
    __resetForTest();
    renderApp("/spaces/sp1/labels/%EB%8C%80%EB%9F%89");

    const section = await screen.findByRole("region", { name: "대량 라벨이 붙은 문서" });
    await within(section).findByText("라벨 문서 0");
    expect(within(section).getAllByRole("link")).toHaveLength(100);
    await user.click(within(section).getByRole("button", { name: "더 보기" }));
    expect(await within(section).findByText("라벨 문서 104")).toBeInTheDocument();
    expect(within(section).getAllByRole("link")).toHaveLength(105);
  });
});

describe("사이드바 트리 — 넓은 폴더", () => {
  it("최상위가 200개를 넘으면 트리 끝에 최상위 더 보기가 보이고 누르면 나머지가 붙는다", async () => {
    const user = userEvent.setup();
    const seed = createSeedData();
    for (let i = 0; i < 210; i++) seed.pages.push(page(`wide${i}`, `넓은 문서 ${i}`, { position: 100 + i }));
    localStorage.setItem("wiki.v1", JSON.stringify(seed));
    __resetForTest();
    renderApp("/spaces/sp1");

    const tree = await screen.findByRole("navigation", { name: "페이지 트리" });
    const more = await within(tree).findByRole("button", { name: "최상위 문서 더 보기" });
    expect(within(tree).queryByText("넓은 문서 209")).not.toBeInTheDocument();
    await user.click(more);
    expect(await within(tree).findByText("넓은 문서 209")).toBeInTheDocument();
    expect(within(tree).queryByRole("button", { name: "최상위 문서 더 보기" })).not.toBeInTheDocument();
  });
});

describe("스페이스 감사 — 쪽 단위", () => {
  const entry = (id: string, minute: number, label: string): AuditEntry => ({
    id, action: "PAGE_TRASHED", targetType: "PAGE", targetId: id, targetLabel: label, detail: null, actorId: "u1",
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString(),
  });

  it("위키 기록은 쪽으로 이어 읽고, 권한 이력은 읽은 범위 안의 것만 시각순으로 끼운다", async () => {
    const user = userEvent.setup();
    const feed = vi.spyOn(store, "listAuditFeed").mockImplementation(async (...args) =>
      args[1]?.page === 1
        ? { entries: [entry("w3", 10, "셋째 위키")], page: 1, size: 2, total: 3, truncated: false, legacy: false }
        : { entries: [entry("w1", 50, "첫째 위키"), entry("w2", 40, "둘째 위키")], page: 0, size: 2, total: 3, truncated: false, legacy: false });
    vi.spyOn(store, "listGrantAudit").mockResolvedValue([
      { ...entry("g-new", 45, "새 권한"), action: "GRANT_GRANTED" },
      { ...entry("g-old", 5, "옛 권한"), action: "GRANT_GRANTED" },
    ]);
    renderApp("/spaces/sp1/settings/audit");

    const table = await screen.findByRole("table", { name: "감사 로그" });
    await within(table).findByText("첫째 위키");
    const labels = () => within(table).getAllByRole("row").slice(1).map((row) => row.textContent ?? "");
    // 위키 쪽이 남아 있으면 가장 오래 읽은 위키 기록(40분)보다 옛 권한 이력(5분)은 아직 끼우지 않는다
    expect(labels().map((t) => t.match(/(첫째 위키|새 권한|둘째 위키|셋째 위키|옛 권한)/)?.[1])).toEqual(["첫째 위키", "새 권한", "둘째 위키"]);

    await user.click(screen.getByRole("button", { name: "더 보기" }));
    await within(table).findByText("셋째 위키");
    expect(feed).toHaveBeenLastCalledWith("sp1", { page: 1, size: 50 });
    expect(labels().map((t) => t.match(/(첫째 위키|새 권한|둘째 위키|셋째 위키|옛 권한)/)?.[1]))
      .toEqual(["첫째 위키", "새 권한", "둘째 위키", "셋째 위키", "옛 권한"]);
    expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
  });

  it("옛 서버 폴백이 잘렸으면 잘림 안내를 보인다", async () => {
    vi.spyOn(store, "listAuditFeed").mockResolvedValue({
      entries: [entry("w1", 50, "옛 경로 기록")], page: 0, size: 1, total: 1, truncated: true, legacy: true,
    });
    renderApp("/spaces/sp1/settings/audit");
    expect(await screen.findByText("최신 100건만 표시했습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
  });
});

describe("빈 쪽·실패·늦은 응답(리뷰 반영)", () => {
  const emptyWithCursor = <T,>() => ({ items: [] as T[], nextCursor: "next", truncated: false });

  it("권한 필터로 빈 쪽만 와도 휴지통은 '비어 있음' 대신 더 보기를 보인다", async () => {
    vi.spyOn(store, "listTrashSlice").mockImplementation(async () => emptyWithCursor());
    renderApp("/spaces/sp1/trash");
    expect(await screen.findByRole("button", { name: "더 보기" })).toBeInTheDocument();
    expect(screen.queryByText("휴지통이 비어 있습니다")).not.toBeInTheDocument();
  });

  it("내 작업: 빈 쪽이어도 더 보기를 보이고, 완료 목록 실패는 그 자리에서 다시 시도한다", async () => {
    const user = userEvent.setup();
    let doneCalls = 0;
    vi.spyOn(store, "listMyTasksSlice").mockImplementation(async (...args) => {
      if (!args[0]) return emptyWithCursor();
      doneCalls += 1;
      if (doneCalls === 1) throw new Error("완료 목록을 읽지 못했습니다");
      return { items: [], nextCursor: null, truncated: false };
    });
    renderApp("/tasks");

    expect(await screen.findByText(/완료한 작업을 불러오지 못했습니다/)).toBeInTheDocument();
    expect(screen.queryByText("남은 작업이 없습니다")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "더 보기" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "다시 시도" }));
    await vi.waitFor(() => expect(screen.queryByText(/완료한 작업을 불러오지 못했습니다/)).not.toBeInTheDocument());
    expect(doneCalls).toBe(2);
  });

  it("최상위 첫 쪽이 비어도 커서가 있으면 '페이지 없음' 대신 최상위 더 보기를 보인다", async () => {
    vi.spyOn(store, "listChildrenSlice").mockImplementation(async (...args) =>
      args[1] === null ? emptyWithCursor() : { items: [], nextCursor: null, truncated: false });
    renderApp("/spaces/sp1");
    expect(await screen.findByRole("button", { name: "최상위 문서 더 보기" })).toBeInTheDocument();
    expect(screen.queryByText("페이지 없음")).not.toBeInTheDocument();
  });
});

