import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 키셋 "더 보기" 목록 — 수백만 행을 한 번에 읽지 않는다. 첫 쪽은 커서 `"0"`, 이어서는 직전 응답의 nextAfter.
 * key(필터)가 바뀌면 처음부터 다시 읽는다. 늦게 도착한 옛 필터의 응답은 버린다(요청 세대 번호).
 * 실패는 빈 목록으로 삼키지 않고 error로 돌려준다 — "없다"와 "못 읽었다"는 다르다.
 */
export function useKeysetList<T>(
  key: string,
  fetchPage: (after: string) => Promise<{ items: T[]; nextAfter: string | null }>,
) {
  const [items, setItems] = useState<T[]>([]);
  const [nextAfter, setNextAfter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const load = useCallback(async (after: string, append: boolean) => {
    const mine = ++generation.current;
    setLoading(true);
    try {
      const page = await fetchRef.current(after);
      if (mine !== generation.current) return;
      setItems((prev) => (append ? [...prev, ...page.items] : page.items));
      setNextAfter(page.nextAfter);
      setError(null);
    } catch (e) {
      if (mine !== generation.current) return;
      setError(e instanceof Error ? e.message : String(e));
      if (!append) setItems([]);
    } finally {
      if (mine === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load("0", false);
  }, [key, load]);

  return {
    items,
    loading,
    error,
    hasMore: nextAfter !== null,
    loadMore: () => (nextAfter !== null ? load(nextAfter, true) : Promise.resolve()),
    reload: () => load("0", false),
  };
}
