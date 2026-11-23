import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 키셋 "더 보기" 목록 — 수백만 행을 한 번에 읽지 않는다. 첫 쪽은 커서 `"0"`, 이어서는 직전 응답의 nextAfter.
 * key(필터)가 바뀌면 옛 행·커서를 **즉시 비우고** 처음부터 다시 읽는다 — 옛 행이 새 필터 아래 남아 눌리거나, 새 요청이
 * 실패했을 때 옛 커서로 "더 보기"가 새 결과에 끼어들면 안 된다. 늦게 도착한 옛 필터의 응답은 버린다(요청 세대 번호).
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
    setItems([]);
    setNextAfter(null);
    setError(null);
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
