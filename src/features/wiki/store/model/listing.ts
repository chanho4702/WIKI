/**
 * 상한·커서가 붙은 목록 한 조각(WIKI-4, 백엔드 `ListSlice`와 같은 계약).
 *
 * 서버는 본문을 **배열 그대로** 두고 쪽 정보를 헤더로 준다 — `X-Next-Cursor`(다음 요청의 cursor, 없으면 끝)와
 * `X-Truncated: true`(쪽 파라미터 없이 부른 옛 호출이 안전 상한에서 잘림). **빈 배열이어도 커서가 있으면 계속**이다
 * (권한 필터로 한 조각이 통째로 걸러질 수 있다). 헤더를 모르는 옛 서버는 둘 다 없으니 "전부 받았다"로 읽힌다.
 * 커서는 화면에 불투명한 문자열이다 — 목업 형식과 서버 형식이 달라도 된다.
 */
export interface ListSlice<T> {
  items: T[];
  nextCursor: string | null;
  truncated: boolean;
}

/** 쪽 요청 — 둘 다 비우면 옛 계약(전량 + 안전 상한). */
export interface SliceQuery {
  cursor?: string | null;
  limit?: number;
}

/** 스페이스 감사 쪽 목록(`GET /spaces/{id}/audit/feed`) — 전역 감사 피드와 같은 모양. */
export interface AuditFeedQuery {
  page?: number;
  size?: number;
  type?: string;
  since?: string;
}

/**
 * 감사 쪽 결과. 새 서버는 `audit/feed`의 `{items,page,size,total}`, 옛 서버(404)는 최신 100건 경로로 폴백하고
 * `legacy: true` — 그때 `truncated`는 그 경로의 `X-Truncated`다(더 오래된 기록은 이 화면에서 볼 수 없다).
 */
export interface AuditFeedResult {
  entries: import("./org").AuditEntry[];
  page: number;
  size: number;
  total: number;
  truncated: boolean;
  legacy: boolean;
}
