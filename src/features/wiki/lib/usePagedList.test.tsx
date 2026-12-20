import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ListSlice } from "../store/types";
import { usePagedList } from "./usePagedList";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const slice = (items: number[], nextCursor: string | null = null): ListSlice<number> => ({
  items,
  nextCursor,
  truncated: false,
});

describe("usePagedList", () => {
  it("더 보기가 진행 중일 때 다시 읽으면 로딩을 풀고 옛 커서로 이어 붙이지 않으며, 늦은 더 보기 응답은 버린다", async () => {
    const more = deferred<ListSlice<number>>();
    let firstCalls = 0;
    const { result } = renderHook(() =>
      usePagedList<number>((cursor) => {
        if (cursor === null) {
          firstCalls += 1;
          return Promise.resolve(firstCalls === 1 ? slice([1, 2], "old") : slice([9], "fresh"));
        }
        return more.promise;
      }, []),
    );
    await waitFor(() => expect(result.current.items).toEqual([1, 2]));

    act(() => {
      void result.current.loadMore();
    });
    expect(result.current.loadingMore).toBe(true);
    await act(async () => result.current.reload());
    expect(result.current.loadingMore).toBe(false);
    expect(result.current.items).toEqual([9]);
    expect(result.current.hasMore).toBe(true);

    await act(async () => more.resolve(slice([3])));
    expect(result.current.items).toEqual([9]); // 옛 자리의 다음 쪽은 붙지 않는다
    expect(result.current.loadingMore).toBe(false);
  });

  it("다시 읽는 중·다시 읽기 실패에도 '덜 읽음'(hasMore)을 유지하고, 다시 읽는 동안 더 보기는 묻지 않는다", async () => {
    const asked: Array<string | null> = [];
    let firstCalls = 0;
    const second = deferred<ListSlice<number>>();
    const { result } = renderHook(() =>
      usePagedList<number>((cursor) => {
        asked.push(cursor);
        if (cursor !== null) return Promise.resolve(slice([3]));
        firstCalls += 1;
        return firstCalls === 2 ? second.promise : Promise.resolve(slice([1, 2], "c1"));
      }, []),
    );
    await waitFor(() => expect(result.current.items).toEqual([1, 2]));
    expect(result.current.hasMore).toBe(true);

    let reloading!: Promise<void>;
    act(() => {
      reloading = result.current.reload();
    });
    // 새 첫 쪽이 오기 전 — 목록은 여전히 덜 읽혔다(지우면 '보이는 N개가 전부'로 오해한다)
    expect(result.current.reloading).toBe(true);
    expect(result.current.hasMore).toBe(true);
    await act(async () => result.current.loadMore());
    expect(asked).toEqual([null, null]); // 옛 커서로 묻지 않았다

    // 다시 읽기가 실패해도 덜 읽힌 상태는 그대로다
    await act(async () => {
      second.reject(new Error("503"));
      await reloading;
    });
    expect(result.current.error).toMatch(/503/);
    expect(result.current.reloading).toBe(false);
    expect(result.current.hasMore).toBe(true);

    // 실패 뒤 더 보기는 옛 커서로 잇지 않고 첫 쪽을 다시 읽는다 — 성공하면 오류도 걷힌다
    await act(async () => result.current.loadMore());
    expect(asked).toEqual([null, null, null]);
    expect(result.current.error).toBeNull();
    expect(result.current.items).toEqual([1, 2]);
    expect(result.current.hasMore).toBe(true);
    await act(async () => result.current.loadMore()); // 이제 커서는 새 목록의 것 — 이어 읽는다
    expect(asked).toEqual([null, null, null, "c1"]);
    expect(result.current.items).toEqual([1, 2, 3]);
  });

  it("빈 쪽은 몇 번 저절로 넘겨 읽고, 그래도 비면 커서를 남겨 더 보기를 보인다", async () => {
    const asked: Array<string | null> = [];
    const { result } = renderHook(() =>
      usePagedList<number>((cursor) => {
        asked.push(cursor);
        const n = cursor === null ? 0 : Number(cursor.slice(1));
        return Promise.resolve(n === 2 ? slice([7], "c3") : slice([], `c${n + 1}`));
      }, []),
    );
    await waitFor(() => expect(result.current.items).toEqual([7]));
    expect(asked).toEqual([null, "c1", "c2"]);
    expect(result.current.hasMore).toBe(true);

    const { result: endless } = renderHook(() =>
      usePagedList<number>((cursor) => Promise.resolve(slice([], `${cursor ?? ""}x`)), []),
    );
    await waitFor(() => expect(endless.current.items).toEqual([]));
    expect(endless.current.hasMore).toBe(true);
  });
});
