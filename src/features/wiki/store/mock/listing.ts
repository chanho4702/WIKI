// 목업 쪽 목록 — 백엔드 ListSlice(WIKI-4) 헤더 계약을 함수 반환값으로 흉내 낸다.
import type { ListSlice, SliceQuery } from "../types";

/**
 * 정렬된 전량에서 한 쪽을 자른다. 쪽 파라미터가 하나라도 오면 쪽 모드(서버 `ListSlice.paged`와 같다),
 * 크기는 거절하지 않고 [1, max]로 자른다. 커서는 화면에 불투명한 문자열(`m<오프셋>`) — 서버 형식과 달라도 된다.
 * 목업 전량에는 안전 상한이 없으므로 옛 호출은 언제나 "전부·안 잘림"이다.
 */
export function mockSlice<T>(all: T[], query: SliceQuery | undefined, defaultSize: number, max: number): ListSlice<T> {
  const paged = Boolean(query?.cursor) || query?.limit !== undefined;
  if (!paged) return { items: all, nextCursor: null, truncated: false };
  let offset = 0;
  if (query?.cursor) {
    const match = /^m(\d+)$/.exec(query.cursor);
    if (!match) throw new Error("잘못된 커서입니다");
    offset = Number(match[1]);
  }
  const size = query?.limit === undefined ? defaultSize : Math.max(1, Math.min(query.limit, max));
  const items = all.slice(offset, offset + size);
  const end = offset + size;
  return { items, nextCursor: end < all.length ? `m${end}` : null, truncated: false };
}
