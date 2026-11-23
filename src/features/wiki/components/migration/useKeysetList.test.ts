import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useKeysetList } from "./useKeysetList";

/** 응답을 손으로 풀어 주는 가짜 쪽 조회 — 요청 중 상태를 들여다보려고. */
function deferredPages() {
  const pending: Array<{ after: string; resolve: (v: { items: string[]; nextAfter: string | null }) => void; reject: (e: Error) => void }> = [];
  const fetchPage = (after: string) =>
    new Promise<{ items: string[]; nextAfter: string | null }>((resolve, reject) => pending.push({ after, resolve, reject }));
  return { pending, fetchPage };
}

describe("useKeysetList", () => {
  /** 옛 필터의 행이 새 필터 아래 남아 눌리거나, 옛 커서로 "더 보기"가 새 결과에 끼어들면 안 된다(Codex 68 P2). */
  it("키가 바뀌면 새 응답을 기다리지 않고 행·커서를 비운다 — 새 요청이 실패해도 옛 커서가 남지 않는다", async () => {
    const pages = deferredPages();
    const { result, rerender } = renderHook(({ k }) => useKeysetList(k, pages.fetchPage), { initialProps: { k: "DEAD_LETTER" } });

    await act(async () => pages.pending[0].resolve({ items: ["a", "b"], nextAfter: "2" }));
    expect(result.current.items).toEqual(["a", "b"]);
    expect(result.current.hasMore).toBe(true);

    rerender({ k: "SKIPPED" });
    expect(result.current.items).toEqual([]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loading).toBe(true);
    expect(pages.pending[1].after).toBe("0");

    await act(async () => pages.pending[1].reject(new Error("못 읽음")));
    await waitFor(() => expect(result.current.error).toBe("못 읽음"));
    expect(result.current.items).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });

  it("늦게 도착한 옛 키의 응답은 버린다", async () => {
    const pages = deferredPages();
    const { result, rerender } = renderHook(({ k }) => useKeysetList(k, pages.fetchPage), { initialProps: { k: "a" } });
    rerender({ k: "b" });

    await act(async () => pages.pending[1].resolve({ items: ["new"], nextAfter: null }));
    await act(async () => pages.pending[0].resolve({ items: ["old"], nextAfter: "9" }));

    expect(result.current.items).toEqual(["new"]);
    expect(result.current.hasMore).toBe(false);
  });
});
