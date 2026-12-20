import { describe, expect, it } from "vitest";
import { mockSlice } from "./listing";

/** 목업 쪽 목록 — 백엔드 ListSlice 계약(쪽 모드 판정·크기 자르기·커서·깨진 커서 거부)을 흉내 낸다. */
describe("mockSlice", () => {
  const all = Array.from({ length: 5 }, (_, i) => i);

  it("쪽 파라미터가 없으면 전부·커서 없음(옛 호출)", () => {
    expect(mockSlice(all, undefined, 2, 3)).toEqual({ items: all, nextCursor: null, truncated: false });
    expect(mockSlice(all, { cursor: null }, 2, 3).nextCursor).toBeNull();
  });

  it("limit만 와도 쪽 모드 — 범위 밖 크기는 [1, max]로 자르고 끝까지 이어진다", () => {
    const first = mockSlice(all, { limit: 99 }, 2, 3);
    expect(first.items).toEqual([0, 1, 2]);
    const second = mockSlice(all, { cursor: first.nextCursor }, 2, 3);
    expect(second.items).toEqual([3, 4]);
    expect(second.nextCursor).toBeNull();
    expect(mockSlice(all, { limit: 0 }, 2, 3).items).toEqual([0]);
  });

  it("깨진 커서는 거부한다", () => {
    expect(() => mockSlice(all, { cursor: "abc" }, 2, 3)).toThrow("잘못된 커서입니다");
  });
});
