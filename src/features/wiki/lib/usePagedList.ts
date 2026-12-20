import { type DependencyList, useCallback, useEffect, useRef, useState } from "react";
import type { ListSlice } from "../store/types";
import { errorMessage } from "./useLoad";

export interface PagedListState<T> {
  /** 지금까지 읽은 행. 첫 쪽을 아직 못 읽었으면 null(스켈레톤). */
  items: T[] | null;
  /** 첫 쪽 실패 사유(서버 한국어 문구). "더 보기" 실패는 `moreError`. */
  error: string | null;
  moreError: string | null;
  /** 서버가 다음 커서를 줬다 — "더 보기"를 보인다. 옛 서버(헤더 없음)는 언제나 false. */
  hasMore: boolean;
  loadingMore: boolean;
  /** 첫 쪽을 다시 읽는 중(쓰기 뒤·다시 시도) — 그동안 더 보기는 눌러도 아무것도 하지 않는다. */
  reloading: boolean;
  /** 옛 계약 호출이 안전 상한에서 잘렸다(`X-Truncated`) — 잘림 안내를 보인다. */
  truncated: boolean;
  loadMore: () => Promise<void>;
  /** 첫 쪽부터 다시(쓰기 뒤·다시 시도). 읽어 둔 뒤쪽은 버린다 — 서버 순서가 바뀌었을 수 있다. */
  reload: () => Promise<void>;
  /** 쓰기 결과를 읽어 둔 목록에 바로 반영한다(재조회 없이 행 하나를 빼는 등). */
  setItems: (update: (items: T[]) => T[]) => void;
}

/**
 * 커서 쪽 목록(WIKI-4) — 첫 쪽 + "더 보기" + 잘림 안내를 한 곳에 모은다.
 *
 * deps가 바뀌면 목록을 비우고 이전 요청의 늦은 응답(첫 쪽·더 보기 모두)을 버린다(`useLoad`와 같은 규칙).
 * **빈 쪽이어도 커서가 있으면 계속**이다 — 권한 필터로 한 쪽이 통째로 걸러질 수 있다(백엔드 ListSlice 계약).
 * 빈 쪽은 몇 번까지 저절로 넘겨 읽고, 그래도 비면 화면이 행 수와 무관하게 "더 보기"를 보인다(`hasMore`).
 *
 * @param fetchPage cursor(null=첫 쪽)를 받아 한 쪽을 읽는다. null을 돌려주면 읽지 않는다(필수 입력이 없을 때).
 */
/** 빈 쪽을 저절로 넘겨 읽는 최대 횟수 — 권한 필터로 한 쪽이 통째로 걸러져도 사용자가 빈 화면에서 "더 보기"를 누르지 않게 */
const EMPTY_SLICE_FOLLOW = 5;

/** 한 쪽을 읽고, 비었는데 커서가 있으면 몇 번 더 이어 읽는다(그래도 비면 커서와 함께 돌려준다). */
async function readFilled<T>(
  fetch: (cursor: string | null) => Promise<ListSlice<T>> | null,
  first: Promise<ListSlice<T>>,
  isCurrent: () => boolean,
): Promise<ListSlice<T>> {
  let slice = await first;
  for (let round = 0; round < EMPTY_SLICE_FOLLOW && slice.items.length === 0 && slice.nextCursor !== null; round++) {
    if (!isCurrent()) break;
    const next = fetch(slice.nextCursor);
    if (!next) break;
    const following = await next;
    slice = { ...following, truncated: slice.truncated || following.truncated };
  }
  return slice;
}

export function usePagedList<T>(
  fetchPage: (cursor: string | null) => Promise<ListSlice<T>> | null,
  deps: DependencyList,
): PagedListState<T> {
  const [items, setItemsState] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  /** 첫 쪽을 다시 읽는 중 — 그동안 더 보기를 막는다(상태는 렌더용, ref는 즉시 판정용) */
  const [reloading, setReloading] = useState(false);
  const reloadingRef = useRef(false);
  /**
   * 들고 있는 커서가 지금 목록의 것이 아니다 — 다시 읽기를 시작한 뒤 새 첫 쪽을 아직 못 받았다(진행 중·실패).
   * "덜 읽었다"(hasMore)는 그대로 알리되, 이 커서로 이어 읽지는 않는다: 쓰기 전 자리의 다음 쪽이라 순서·중복이
   * 어긋난다. 그동안 더 보기는 첫 쪽을 다시 읽는다.
   */
  const staleCursorRef = useRef(false);
  // 세대 — deps 변경·reload마다 올려 늦은 응답을 버린다
  const generation = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const loadFirst = useCallback(async () => {
    const gen = ++generation.current;
    setError(null);
    setMoreError(null);
    // 진행 중이던 "더 보기"는 이 세대에서 버려진다 — 그 finally가 정리하지 못하니 여기서 푼다.
    // 옛 커서는 **지우지 않는다**: 목록이 덜 읽혔다는 사실(hasMore)은 새 첫 쪽이 오거나 실패해도 그대로여야 한다
    // (지우면 휴지통 비우기 확인이 보이는 개수만 지우는 것처럼 말한다). 대신 다시 읽는 동안 더 보기를 막는다 —
    // 옛 자리의 다음 쪽을 새 첫 쪽 뒤에 이어 붙이면 순서가 어긋난다.
    setLoadingMore(false);
    reloadingRef.current = true;
    staleCursorRef.current = true;
    setReloading(true);
    const pending = fetchRef.current(null);
    if (!pending) {
      reloadingRef.current = false;
      setReloading(false);
      return;
    }
    try {
      const slice = await readFilled(fetchRef.current, pending, () => gen === generation.current);
      if (gen !== generation.current) return;
      staleCursorRef.current = false;
      setItemsState(slice.items);
      setCursor(slice.nextCursor);
      setTruncated(slice.truncated);
    } catch (e) {
      if (gen === generation.current) setError(errorMessage(e));
    } finally {
      if (gen === generation.current) {
        reloadingRef.current = false;
        setReloading(false);
      }
    }
  }, []);

  useEffect(() => {
    setItemsState(null);
    setCursor(null); // 다른 목록이다 — 옛 목록의 커서는 의미가 없다
    staleCursorRef.current = false;
    setTruncated(false);
    setLoadingMore(false);
    void loadFirst();
    return () => {
      generation.current += 1;
    };
    // fetchPage는 렌더마다 새 함수다 — 무엇을 읽는지는 호출부의 deps가 정한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const loadMore = useCallback(async () => {
    if (cursor === null || loadingMore || reloadingRef.current) return;
    // 다시 읽기가 실패해 커서가 옛 목록의 것이면 첫 쪽부터 다시 읽는다(오류도 거기서 지운다)
    if (staleCursorRef.current) return loadFirst();
    const gen = generation.current;
    const pending = fetchRef.current(cursor);
    if (!pending) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const slice = await readFilled(fetchRef.current, pending, () => gen === generation.current);
      if (gen !== generation.current) return;
      setItemsState((prev) => [...(prev ?? []), ...slice.items]);
      setCursor(slice.nextCursor);
    } catch (e) {
      if (gen === generation.current) setMoreError(errorMessage(e));
    } finally {
      if (gen === generation.current) setLoadingMore(false);
    }
  }, [cursor, loadingMore, loadFirst]);

  const setItems = useCallback((update: (items: T[]) => T[]) => {
    setItemsState((prev) => (prev === null ? prev : update(prev)));
  }, []);

  return {
    items,
    error,
    moreError,
    hasMore: cursor !== null,
    loadingMore,
    reloading,
    truncated,
    loadMore,
    reload: loadFirst,
    setItems,
  };
}
