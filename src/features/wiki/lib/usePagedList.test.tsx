import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ListSlice } from "../store/types";
import { usePagedList } from "./usePagedList";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}
const slice = (items: number[], nextCursor: string | null = null): ListSlice<number> => ({
  items,
  nextCursor,
  truncated: false,
});

describe("usePagedList", () => {
  it("더 보기가 진행 중일 때 다시 읽으면 로딩을 풀고 옛 커서를 거두며, 늦은 더 보기 응답은 버린다", async () => {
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
