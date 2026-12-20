import { afterEach, describe, expect, it, vi } from "vitest";
import * as client from "./apiClient";

/**
 * 목록 쪽 헤더(WIKI-4, 백엔드 `ListSlice`) — 본문은 배열 그대로, 다음 커서는 `X-Next-Cursor`, 옛 호출의 잘림은
 * `X-Truncated: true`. 쪽 함수는 헤더를 그대로 넘기고, 전량 함수는 잘리면 커서로 끝까지 이어 읽는다.
 */
function res(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
const node = (id: number) => ({ id, parentId: null, title: `p${id}`, position: id, childCount: 0 });
const trashRow = (id: number) => ({
  id, title: `t${id}`, type: "page", icon: null, deletedAt: "2026-12-01T00:00:00Z", deletedBy: 1, descendantCount: 0,
});
afterEach(() => vi.restoreAllMocks());

describe("쪽 함수", () => {
  it("listChildrenSlice는 cursor·limit을 기존 쿼리에 붙이고 헤더를 그대로 넘긴다", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(
      res(200, [node(1)], { "X-Next-Cursor": "abc=" }),
    );
    const { listChildrenSlice } = await import("./wikiApi");
    const slice = await listChildrenSlice("3", "7", { cursor: "c 1", limit: 200 });
    expect(spy).toHaveBeenCalledWith("/api/wiki/spaces/3/pages/children?parentId=7&cursor=c%201&limit=200");
    expect(slice).toMatchObject({ nextCursor: "abc=", truncated: false });
    expect(slice.items.map((n) => n.id)).toEqual(["1"]);
  });

  it("옛 서버(헤더 없음)는 끝·안 잘림으로 읽는다 — 빈 배열이어도 커서가 있으면 계속", async () => {
    vi.spyOn(client, "sharedApiFetch")
      .mockResolvedValueOnce(res(200, [trashRow(1)]))
      .mockResolvedValueOnce(res(200, [], { "X-Next-Cursor": "n2" }));
    const { listTrashSlice } = await import("./wikiApi");
    expect(await listTrashSlice("3", { limit: 50 })).toMatchObject({ nextCursor: null, truncated: false });
    const empty = await listTrashSlice("3", { cursor: "n1", limit: 50 });
    expect(empty.items).toEqual([]);
    expect(empty.nextCursor).toBe("n2");
  });

  it("보관·작업·라벨·첨부 쪽 경로", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch").mockImplementation(async () => res(200, []));
    const api = await import("./wikiApi");
    await api.listArchiveSlice("3", { limit: 50 });
    await api.listMyTasksSlice(true, { cursor: "x", limit: 50 });
    await api.listPagesWithLabelSlice("3", "회의 록", { limit: 100 });
    await api.listAttachmentsSlice("9", { cursor: "y" });
    expect(spy.mock.calls.map(([path]) => path)).toEqual([
      "/api/wiki/spaces/3/archive?limit=50",
      "/api/wiki/tasks/mine?done=true&cursor=x&limit=50",
      "/api/wiki/spaces/3/labels/%ED%9A%8C%EC%9D%98%20%EB%A1%9D/pages?limit=100",
      "/api/wiki/pages/9/attachments?cursor=y",
    ]);
  });
});

describe("전량 함수의 잘림 복구", () => {
  it("안전 상한을 다 쓰고도 커서가 남으면 잘린 목록을 돌려주지 않고 오류를 던진다", async () => {
    const { collectAll, TOO_LONG_MESSAGE } = await import("./api/http");
    let n = 0;
    const endless = async () => ({ items: [n++], nextCursor: "again", truncated: false });
    await expect(collectAll(endless)).rejects.toThrow(TOO_LONG_MESSAGE);
    expect(n).toBe(101); // 첫 호출 + 이어 읽기 100번까지만
  });

  it("첫 호출은 예전 경로 그대로, 잘려서 커서가 오면 상한 크기로 끝까지 이어 읽는다", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch")
      .mockResolvedValueOnce(res(200, [node(1), node(2)], { "X-Next-Cursor": "c2", "X-Truncated": "true" }))
      .mockResolvedValueOnce(res(200, [node(3)], { "X-Next-Cursor": "c3" }))
      .mockResolvedValueOnce(res(200, [node(4)]));
    const { listDescendants } = await import("./wikiApi");
    const all = await listDescendants("5");
    expect(all.map((n) => n.id)).toEqual(["1", "2", "3", "4"]);
    expect(spy.mock.calls.map(([path]) => path)).toEqual([
      "/api/wiki/pages/5/descendants",
      "/api/wiki/pages/5/descendants?cursor=c2&limit=1000",
      "/api/wiki/pages/5/descendants?cursor=c3&limit=1000",
    ]);
  });

  it("옛 서버는 한 번으로 끝난다(스페이스 목록)", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(
      res(200, [{ id: 1, key: "dev", name: "개발", createdAt: "2026-01-01T00:00:00Z" }]),
    );
    const { listSpaces } = await import("./wikiApi");
    expect((await listSpaces()).map((s) => s.id)).toEqual(["1"]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("/api/wiki/spaces");
  });
});

describe("스페이스 감사 쪽 목록", () => {
  it("audit/feed를 page·size로 읽고 옛 감사 행 모양으로 바꾼다", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(
      res(200, {
        items: [{
          id: 11, eventType: "PAGE_TRASHED", actorId: 7, spaceId: 3, spaceKey: "DEV", pageId: 55,
          targetTitle: "설계", summary: "페이지 휴지통 이동 — 하위 2개", occurredAt: "2026-12-01T00:00:00Z",
        }],
        page: 1, size: 50, total: 120,
      }),
    );
    const { listAuditFeed } = await import("./wikiApi");
    const feed = await listAuditFeed("3", { page: 1, size: 50 });
    expect(spy).toHaveBeenCalledWith("/api/wiki/spaces/3/audit/feed?page=1&size=50");
    expect(feed).toMatchObject({ page: 1, size: 50, total: 120, legacy: false, truncated: false });
    expect(feed.entries[0]).toEqual({
      id: "11", action: "PAGE_TRASHED", targetType: "PAGE", targetId: "55", targetLabel: "설계",
      detail: "하위 2개", actorId: "7", createdAt: "2026-12-01T00:00:00Z",
    });
  });

  it("피드가 없는 옛 서버(404)는 최신 100건 경로로 폴백하고 X-Truncated를 알린다", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch")
      .mockResolvedValueOnce(res(404, { error: "찾을 수 없습니다" }))
      .mockResolvedValueOnce(res(200, [{
        id: 1, action: "PAGE_PURGED", targetType: "PAGE", targetId: 4, targetLabel: "옛 문서",
        detail: null, actorId: 2, createdAt: "2026-11-01T00:00:00Z",
      }], { "X-Truncated": "true" }));
    const { listAuditFeed } = await import("./wikiApi");
    const feed = await listAuditFeed("3");
    expect(spy.mock.calls[1][0]).toBe("/api/wiki/spaces/3/audit");
    expect(feed).toMatchObject({ legacy: true, truncated: true, total: 1 });
    expect(feed.entries[0]).toMatchObject({ id: "1", targetId: "4", actorId: "2" });
  });
});
