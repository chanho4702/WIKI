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
 *
 * @param fetchPage cursor(null=첫 쪽)를 받아 한 쪽을 읽는다. null을 돌려주면 읽지 않는다(필수 입력이 없을 때).
 */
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
  // 세대 — deps 변경·reload마다 올려 늦은 응답을 버린다
  const generation = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const loadFirst = useCallback(async () => {
    const gen = ++generation.current;
    setError(null);
    setMoreError(null);
    const pending = fetchRef.current(null);
    if (!pending) return;
    try {
      const slice = await pending;
      if (gen !== generation.current) return;
      setItemsState(slice.items);
      setCursor(slice.nextCursor);
      setTruncated(slice.truncated);
    } catch (e) {
      if (gen === generation.current) setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    setItemsState(null);
    setCursor(null);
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
    if (cursor === null || loadingMore) return;
    const gen = generation.current;
    const pending = fetchRef.current(cursor);
    if (!pending) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const slice = await pending;
      if (gen !== generation.current) return;
      setItemsState((prev) => [...(prev ?? []), ...slice.items]);
      setCursor(slice.nextCursor);
    } catch (e) {
      if (gen === generation.current) setMoreError(errorMessage(e));
    } finally {
      if (gen === generation.current) setLoadingMore(false);
    }
  }, [cursor, loadingMore]);

  const setItems = useCallback((update: (items: T[]) => T[]) => {
    setItemsState((prev) => (prev === null ? prev : update(prev)));
  }, []);

  return {
    items,
    error,
    moreError,
    hasMore: cursor !== null,
    loadingMore,
    truncated,
    loadMore,
    reload: loadFirst,
    setItems,
  };
}
