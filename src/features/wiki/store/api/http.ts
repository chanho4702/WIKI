// 백엔드 어댑터 공용 — 응답 파싱과 4xx/5xx의 한국어 오류 변환.
import { extractError } from "../mapping";
import type { ListSlice, SliceQuery } from "../types";

/** 백엔드 응답(JSON) 파싱 + 4xx/5xx를 한국어 에러로 변환. 이후 태스크(pages/versions/attachments)도 재사용. */
export async function json<T>(res: Response): Promise<T> {
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(extractError(res.status, body));
  return body as T;
}

/** 목록 응답(본문은 배열 그대로) + 쪽 헤더(WIKI-4 `ListSlice`). 옛 서버는 헤더가 없어 "끝·안 잘림"으로 읽힌다. */
export async function jsonSlice<T>(res: Response): Promise<ListSlice<T>> {
  const items = (await json<T[] | null>(res)) ?? [];
  return {
    items,
    nextCursor: res.headers.get("X-Next-Cursor") || null,
    truncated: res.headers.get("X-Truncated") === "true",
  };
}

/** 쪽 파라미터를 기존 쿼리에 덧붙인다 — 둘 다 없으면 경로를 그대로 둔다(옛 계약 호출). */
export function withSlice(path: string, query?: SliceQuery): string {
  const params: string[] = [];
  if (query?.cursor) params.push(`cursor=${encodeURIComponent(query.cursor)}`);
  if (query?.limit !== undefined) params.push(`limit=${query.limit}`);
  if (params.length === 0) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${params.join("&")}`;
}

/** 전량 함수가 이어 읽는 최대 쪽 수 — 서버 커서가 어긋나도 무한히 돌지 않는다. */
const MAX_FOLLOW_PAGES = 100;
export const TOO_LONG_MESSAGE = "목록이 너무 길어 끝까지 읽지 못했습니다. 범위를 좁혀 다시 시도하세요.";

/**
 * 전량 함수(옛 계약)의 잘림 복구 — 첫 호출은 예전 경로 그대로(파라미터 없음)이고, 서버가 안전 상한에서
 * 잘라 `X-Next-Cursor`를 주면 그 커서로 끝까지 이어 읽는다. 내보내기·이동 미리보기처럼 **전부가 필요한**
 * 호출자가 상한에서 조용히 잘린 목록을 받지 않게 한다. 옛 서버는 커서가 없어 한 번으로 끝난다.
 */
export async function collectAll<T>(fetchPage: (cursor: string | null) => Promise<ListSlice<T>>): Promise<T[]> {
  const first = await fetchPage(null);
  const items = [...first.items];
  let cursor = first.nextCursor;
  for (let round = 0; cursor !== null && round < MAX_FOLLOW_PAGES; round++) {
    const next = await fetchPage(cursor);
    items.push(...next.items);
    cursor = next.nextCursor;
  }
  // 안전 상한을 다 쓰고도 커서가 남았다 — 잘린 목록을 "전부"로 돌려주지 않는다(내보내기·이동 미리보기가 조용히 빠뜨림)
  if (cursor !== null) throw new Error(TOO_LONG_MESSAGE);
  return items;
}
