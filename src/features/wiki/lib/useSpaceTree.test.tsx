import { StrictMode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PageNode } from "../store/types";
import { listAncestors, listChildren, listChildrenSlice, listPagesByIds } from "../store/wikiStore";
import { useSpaceTree } from "./useSpaceTree";

// 훅은 쪽 함수(listChildrenSlice)를 부른다 — 기존 시나리오는 커서 없는 쪽(= 옛 서버·전부)이라
// 쪽 함수를 listChildren 목으로 이어 붙여 그대로 둔다. 커서 시나리오는 쪽 목을 직접 바꾼다.
vi.mock("../store/wikiStore", () => {
  const listChildren = vi.fn();
  return {
    listPagesByIds: vi.fn(),
    listAncestors: vi.fn(),
    listChildren,
    listChildrenSlice: vi.fn((spaceId: string, parentId: string | null) =>
      Promise.resolve(listChildren(spaceId, parentId)).then((items) => ({ items, nextCursor: null, truncated: false }))),
  };
});
const delegateSlice = vi.mocked(listChildrenSlice).getMockImplementation()!;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function node(id: string, parentId: string | null = null): PageNode {
  return { id, parentId, title: id, type: "page", status: "published", position: 1, childCount: 1 };
}

beforeEach(() => {
  vi.mocked(listChildrenSlice).mockReset().mockImplementation(delegateSlice);
  vi.mocked(listChildren).mockReset().mockResolvedValue([]);
  vi.mocked(listAncestors).mockReset().mockResolvedValue([]);
  // 최상위 대상이 루트 첫 쪽에 없을 때만 묻는다 — 기본은 트리 대상(일반 문서)
  vi.mocked(listPagesByIds).mockReset().mockImplementation(async (_s: string, ids: string[]) => ids.map((id) => node(id)));
});

describe("스페이스 지연 트리 요청", () => {
  it("깊은 링크의 모든 조상 가지를 앞 단계 응답 전에 요청한다", async () => {
    const first = deferred<PageNode[]>();
    const second = deferred<PageNode[]>();
    const third = deferred<PageNode[]>();
    vi.mocked(listChildren).mockImplementation(async (_spaceId, parentId) => {
      if (parentId === "a") return first.promise;
      if (parentId === "b") return second.promise;
      if (parentId === "c") return third.promise;
      return [node("a")];
    });
    vi.mocked(listAncestors).mockResolvedValue([node("a"), node("b", "a"), node("c", "b")]);
    const { result } = renderHook(() => useSpaceTree("sp1"));
    let revealing!: Promise<void>;

    await act(async () => {
      revealing = result.current.reveal("target");
    });

    expect(listChildren).toHaveBeenCalledWith("sp1", "a");
    expect(listChildren).toHaveBeenCalledWith("sp1", "b");
    expect(listChildren).toHaveBeenCalledWith("sp1", "c");
    await act(async () => {
      third.resolve([node("target", "c")]);
      second.resolve([node("c", "b")]);
      first.resolve([node("b", "a")]);
      await revealing;
    });
    expect(result.current.nodes.map((item) => item.id).sort()).toEqual(["a", "b", "c", "target"]);
    expect(result.current.expanded).toEqual(new Set(["a", "b", "c"]));
  });

  it("StrictMode에서 반복 토글과 reveal이 겹쳐도 같은 부모의 진행 요청을 공유한다", async () => {
    const children = deferred<PageNode[]>();
    vi.mocked(listChildren).mockImplementation(async (_spaceId, parentId) =>
      parentId === "a" ? children.promise : [node("a")],
    );
    vi.mocked(listAncestors).mockResolvedValue([node("a")]);
    const { result } = renderHook(() => useSpaceTree("sp1"), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let revealing!: Promise<void>;

    await act(async () => {
      result.current.toggle("a");
      result.current.toggle("a");
      result.current.toggle("a");
      revealing = result.current.reveal("child");
    });

    expect(vi.mocked(listChildren).mock.calls.filter(([, parentId]) => parentId === "a")).toHaveLength(1);
    expect(result.current.expanded.has("a")).toBe(true);
    await act(async () => {
      children.resolve([node("child", "a")]);
      await revealing;
    });
    act(() => {
      result.current.toggle("a");
      result.current.toggle("a");
    });
    expect(vi.mocked(listChildren).mock.calls.filter(([, parentId]) => parentId === "a")).toHaveLength(1);
    expect(result.current.nodes.map((item) => item.id)).toEqual(["a", "child"]);
  });

  it("최초 루트가 늦게 도착해도 먼저 받은 자손과 펼침 상태를 보존한다", async () => {
    const roots = deferred<PageNode[]>();
    vi.mocked(listChildren).mockImplementation(async (_spaceId, parentId) =>
      parentId === null ? roots.promise : [node("child", "a")],
    );
    vi.mocked(listAncestors).mockResolvedValue([node("a")]);
    const { result } = renderHook(() => useSpaceTree("sp1"));

    await act(async () => result.current.reveal("child"));
    expect(result.current.nodes).toEqual([node("child", "a")]);
    expect(result.current.loading).toBe(true);
    await act(async () => roots.resolve([node("a")]));

    expect(result.current.nodes.map((item) => item.id).sort()).toEqual(["a", "child"]);
    expect(result.current.expanded.has("a")).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it("스페이스를 옮긴 뒤 도착한 자식 응답과 reveal의 펼침 결과를 무시한다", async () => {
    const children = deferred<PageNode[]>();
    vi.mocked(listChildren).mockImplementation(async (spaceId, parentId) => {
      if (parentId === "a") return children.promise;
      return [node(spaceId === "sp1" ? "a" : "other")];
    });
    vi.mocked(listAncestors).mockResolvedValue([node("a")]);
    const { result, rerender } = renderHook(({ spaceId }) => useSpaceTree(spaceId), {
      initialProps: { spaceId: "sp1" },
    });
    let revealing!: Promise<void>;
    await act(async () => {
      revealing = result.current.reveal("child");
    });

    rerender({ spaceId: "sp2" });
    await waitFor(() => expect(result.current.nodes).toEqual([node("other")]));
    await act(async () => {
      children.resolve([node("child", "a")]);
      await revealing;
    });

    expect(result.current.nodes).toEqual([node("other")]);
    expect(result.current.expanded.size).toBe(0);
    expect(result.current.error).toBeNull();
  });

  it("같은 스페이스로 돌아와도 이전 진입의 조상 응답으로 조회를 이어가지 않는다", async () => {
    const ancestors = deferred<PageNode[]>();
    vi.mocked(listAncestors).mockReturnValue(ancestors.promise);
    const { result, rerender } = renderHook(({ spaceId }) => useSpaceTree(spaceId), {
      initialProps: { spaceId: "sp1" },
    });
    let revealing!: Promise<void>;
    await act(async () => {
      revealing = result.current.reveal("child");
    });
    rerender({ spaceId: "sp2" });
    rerender({ spaceId: "sp1" });

    await act(async () => {
      ancestors.resolve([node("a")]);
      await revealing;
    });

    expect(vi.mocked(listChildren).mock.calls).toEqual([["sp1", null], ["sp2", null], ["sp1", null]]);
    expect(result.current.expanded.size).toBe(0);
  });

  it("refresh는 받은 가지와 진행 중인 가지만 갱신하고 늦은 이전 응답을 버린다", async () => {
    const oldChildren = deferred<PageNode[]>();
    const newChildren = deferred<PageNode[]>();
    vi.mocked(listChildren)
      .mockResolvedValueOnce([node("a")])
      .mockReturnValueOnce(oldChildren.promise)
      .mockResolvedValueOnce([node("a"), node("new-root")])
      .mockReturnValueOnce(newChildren.promise);
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.toggle("a"));
    let refreshing!: Promise<void>;

    await act(async () => {
      refreshing = result.current.refresh();
    });
    expect(vi.mocked(listChildren).mock.calls).toEqual([["sp1", null], ["sp1", "a"], ["sp1", null], ["sp1", "a"]]);
    await act(async () => {
      newChildren.resolve([node("new-child", "a")]);
      await refreshing;
    });
    await act(async () => oldChildren.resolve([node("old-child", "a")]));

    expect(result.current.nodes.map((item) => item.id).sort()).toEqual(["a", "new-child", "new-root"]);
    expect(result.current.expanded.has("a")).toBe(true);
  });

  it("최초 루트 조회 중 변경되어도 refresh로 최신 루트를 표시한다", async () => {
    const oldRoots = deferred<PageNode[]>();
    const newRoots = deferred<PageNode[]>();
    vi.mocked(listChildren).mockReturnValueOnce(oldRoots.promise).mockReturnValueOnce(newRoots.promise);
    const { result } = renderHook(() => useSpaceTree("sp1"));
    let refreshing!: Promise<void>;
    await act(async () => {
      refreshing = result.current.refresh();
    });
    await act(async () => oldRoots.resolve([node("old-root")]));
    expect(result.current.loading).toBe(true);
    expect(result.current.nodes).toEqual([]);
    await act(async () => {
      newRoots.resolve([node("new-root")]);
      await refreshing;
    });

    expect(result.current.nodes).toEqual([node("new-root")]);
    expect(result.current.loading).toBe(false);
  });

  it("자식 조회 실패를 캐시하지 않아 다시 펼치면 재시도한다", async () => {
    vi.mocked(listChildren)
      .mockResolvedValueOnce([node("a")])
      .mockRejectedValueOnce(new Error("일시적인 조회 실패"))
      .mockResolvedValueOnce([node("child", "a")]);
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => result.current.toggle("a"));
    expect(result.current.error).toBeNull();

    await act(async () => {
      result.current.toggle("a");
      result.current.toggle("a");
    });

    expect(vi.mocked(listChildren).mock.calls.filter(([, parentId]) => parentId === "a")).toHaveLength(2);
    expect(result.current.nodes.map((item) => item.id)).toEqual(["a", "child"]);
  });

  it("이전 스페이스의 루트 실패가 현재 스페이스의 오류로 남지 않는다", async () => {
    const oldRoots = deferred<PageNode[]>();
    vi.mocked(listChildren).mockReturnValueOnce(oldRoots.promise).mockResolvedValue([node("other")]);
    const { result, rerender } = renderHook(({ spaceId }) => useSpaceTree(spaceId), {
      initialProps: { spaceId: "sp1" as string | null },
    });
    rerender({ spaceId: "sp2" });
    await act(async () => oldRoots.reject(new Error("이전 스페이스 조회 실패")));

    expect(result.current.nodes).toEqual([node("other")]);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
    rerender({ spaceId: null });
    expect(result.current.nodes).toEqual([]);
    expect(result.current.expanded.size).toBe(0);
    expect(result.current.loading).toBe(false);
  });
});

describe("넓은 폴더 쪽 읽기(WIKI-4)", () => {
  function slice(items: PageNode[], nextCursor: string | null = null) {
    return { items, nextCursor, truncated: false };
  }

  it("첫 쪽은 쪽 크기로 묻고, 커서가 있으면 그 부모에 더 보기 → 뒤에 붙인다", async () => {
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, parentId, query) => {
      if (parentId === null && !query.cursor) return slice([node("a"), node("b")], "c1");
      if (parentId === null && query.cursor === "c1") return slice([node("c")]);
      return slice([]);
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(listChildrenSlice).toHaveBeenCalledWith("sp1", null, { limit: 200 });
    expect(result.current.moreParents.has("")).toBe(true);

    await act(async () => result.current.loadMore(null));

    expect(listChildrenSlice).toHaveBeenCalledWith("sp1", null, { cursor: "c1", limit: 200 });
    expect(result.current.nodes.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(result.current.moreParents.has("")).toBe(false);
  });

  it("새로 고침은 더 보기로 늘린 범위까지 한 번에 다시 읽어 뒤쪽 노드를 잃지 않는다", async () => {
    const many = Array.from({ length: 200 }, (_, i) => node(`p${i}`));
    const more = Array.from({ length: 50 }, (_, i) => node(`q${i}`));
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, _p, query) => {
      if (query.cursor === "c1") return slice(more);
      if (query.limit === 250) return slice([...many, ...more]);
      return slice(many, "c1");
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => result.current.loadMore(null));
    await act(async () => result.current.refresh());

    expect(listChildrenSlice).toHaveBeenLastCalledWith("sp1", null, { limit: 250 });
    expect(result.current.nodes).toHaveLength(250);
  });

  it("깊은 링크의 대상이 넓은 폴더 뒤쪽이면 보일 때까지 그 가지를 이어 읽는다", async () => {
    vi.mocked(listAncestors).mockResolvedValue([node("folder")]);
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, parentId, query) => {
      if (parentId === null) return slice([node("folder")]);
      if (!query.cursor) return slice([node("x1", "folder")], "c1");
      if (query.cursor === "c1") return slice([node("x2", "folder")], "c2");
      return slice([node("target", "folder")]);
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.reveal("target"));

    expect(result.current.nodes.map((item) => item.id)).toContain("target");
    expect(result.current.expanded.has("folder")).toBe(true);
    expect(result.current.moreParents.has("folder")).toBe(false);
  });

  it("최상위 문서가 루트 첫 쪽 뒤에 있으면 루트의 다음 쪽을 읽어 보이게 한다", async () => {
    vi.mocked(listAncestors).mockResolvedValue([]); // 최상위 문서 — 조상 없음
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, parentId, query) => {
      if (parentId !== null) return slice([]);
      if (!query.cursor) return slice([node("r1")], "c1");
      return slice([node("top-target")]);
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.reveal("top-target"));

    expect(result.current.nodes.map((item) => item.id)).toContain("top-target");
    expect(result.current.moreParents.has("")).toBe(false);
  });

  it("블로그 글은 트리 밖이라 루트 첫 쪽에 없어도 루트 쪽을 이어 읽지 않는다", async () => {
    vi.mocked(listAncestors).mockResolvedValue([]); // 블로그 글 — 조상 없음
    vi.mocked(listPagesByIds).mockImplementation(async (_s: string, ids: string[]) =>
      ids.map((id) => ({ ...node(id), type: "blog" as const })));
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, parentId, query) => {
      if (parentId !== null) return slice([]);
      return slice([node(`r-${query.cursor ?? "0"}`)], `${query.cursor ?? ""}x`); // 끝없이 이어지는 넓은 루트
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.reveal("blog-post"));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(listPagesByIds).toHaveBeenCalledWith("sp1", ["blog-post"]);
    expect(vi.mocked(listChildrenSlice).mock.calls.filter(([, parentId, query]) => parentId === null && query.cursor)).toEqual([]);
    expect(result.current.moreParents.has("")).toBe(true); // 루트 더 보기는 사용자 몫으로 남는다
  });

  it("최상위 조상이 루트 첫 쪽 뒤에 있으면 루트부터 이어 읽어 조상과 대상을 함께 보인다", async () => {
    vi.mocked(listAncestors).mockResolvedValue([node("late-folder")]);
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, parentId, query) => {
      if (parentId === "late-folder") return slice([node("target", "late-folder")]);
      if (!query.cursor) return slice([node("r1")], "c1");
      return slice([node("late-folder")]);
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.reveal("target"));

    expect(result.current.nodes.map((item) => item.id)).toEqual(expect.arrayContaining(["late-folder", "target"]));
  });

  it("깊은 링크 이어 읽기가 실패하면 같은 쪽을 다시 묻지 않고 멈춘다 — 커서는 남아 더 보기로 재시도", async () => {
    vi.mocked(listAncestors).mockResolvedValue([node("folder")]);
    let failures = 0;
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, parentId, query) => {
      if (parentId === null) return slice([node("folder")]);
      if (!query.cursor) return slice([node("x1", "folder")], "c1");
      failures += 1;
      throw new Error("요청이 너무 많습니다");
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.reveal("target"));

    expect(failures).toBe(1);
    expect(result.current.moreParents.has("folder")).toBe(true);
    expect(result.current.loadingMore.has("folder")).toBe(false);
  });

  it("새로 고침이 진행 중인 더 보기를 대신해도 로딩 표시가 남지 않는다", async () => {
    const pendingMore = deferred<ReturnType<typeof slice>>();
    vi.mocked(listChildrenSlice).mockImplementation(async (_s, _p, query) => {
      if (query.cursor === "c1") return pendingMore.promise;
      return slice([node("a")], "c1");
    });
    const { result } = renderHook(() => useSpaceTree("sp1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      void result.current.loadMore(null);
    });
    expect(result.current.loadingMore.has("")).toBe(true);
    await act(async () => result.current.refresh());
    await act(async () => {
      pendingMore.resolve(slice([node("late")]));
    });

    expect(result.current.loadingMore.has("")).toBe(false);
    expect(result.current.moreParents.has("")).toBe(true); // 새로 고침이 준 커서는 그대로
  });
});

