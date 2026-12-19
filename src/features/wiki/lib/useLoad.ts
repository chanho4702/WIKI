import { type DependencyList, useCallback, useEffect, useState } from "react";

export interface LoadState<T> {
  /** 읽은 값. 아직 못 읽었거나 실패했으면 undefined. */
  data: T | undefined;
  /** 실패 사유(서버의 한국어 메시지 그대로). 성공·진행 중이면 null. */
  error: string | null;
  /** 같은 입력으로 다시 읽는다 — 에러 상태의 "다시 시도". */
  retry: () => void;
}

/** 던져진 값을 화면 문장으로 — 스토어는 사용자에게 보일 한국어 메시지를 Error에 싣는다. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 화면 하나의 단건 로드 — **취소 플래그 + 에러 + 다시 시도**를 한 곳에 모은다(WIKI-4).
 *
 * 예전에는 화면마다 `.then(setX)`만 걸어 두어 세 가지가 반복해서 새었다: 실패하면 스켈레톤이 영영
 * 돌거나(catch 없음) 빈 목록으로 둔갑했고(catch → []), 입력이 바뀐 뒤 도착한 늦은 응답이 새 화면을
 * 덮었다. 이 훅은 deps가 바뀌면 값을 비우고(스켈레톤으로) 이전 요청의 응답을 버린다.
 *
 * @param load 읽기. null을 돌려주면 읽지 않는다(필수 입력이 아직 없을 때) — data는 undefined로 남는다.
 *   인라인 화살표로 넘겨야 eslint `react-hooks/exhaustive-deps`(additionalHooks)가 deps를 대조한다.
 * @param deps load가 읽는 입력.
 */
export function useLoad<T>(load: () => Promise<T> | null, deps: DependencyList): LoadState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setData(undefined);
    setError(null);
    const pending = load();
    if (!pending) return;
    let cancelled = false;
    pending.then(
      (value) => {
        if (!cancelled) setData(value);
      },
      (e: unknown) => {
        if (!cancelled) setError(errorMessage(e));
      },
    );
    return () => {
      cancelled = true;
    };
    // load는 렌더마다 새 함수다 — 무엇을 읽는지는 호출부의 deps가 정한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, error, retry };
}
