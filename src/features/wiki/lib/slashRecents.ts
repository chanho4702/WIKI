/**
 * 슬래시 메뉴·요소 브라우저 "최근 사용"(WIKI-1 B1) — 보는 사람의 취향 기록이라 도메인 데이터가 아니다.
 * store 계약을 넓히지 않고 `lib/*` 프리퍼런스 모듈이 담당한다(pageWidth·codeBlockPrefs와 같은 규약).
 *
 * 저장하는 건 항목 id뿐이다 — 어떤 문서를 봤는지 드러내지 않으므로 공개 문서 인스턴스와 키를 나누지
 * 않는다(storageKey.ts의 "공유해도 되는 값" 규칙). 모르는 id(메뉴에서 빠진 항목)는 읽는 쪽이 걸러낸다.
 */
const STORAGE_KEY = "wiki.ui.slashRecents";

/** 빈 검색어 맨 위 "최근 사용" 그룹에 보이는 최대 개수(명세 B1). */
export const SLASH_RECENTS_LIMIT = 5;

export function loadSlashRecents(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string").slice(0, SLASH_RECENTS_LIMIT);
  } catch {
    // 손상된 값·저장소 접근 불가(사생활 모드 등) — 최근 사용 없이 동작한다
    return [];
  }
}

/** 방금 고른 항목을 맨 앞으로 — 중복은 한 번만, 최대 개수를 넘으면 오래된 것부터 뺀다. */
export function recordSlashRecent(id: string): void {
  const next = [id, ...loadSlashRecents().filter((existing) => existing !== id)].slice(0, SLASH_RECENTS_LIMIT);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 저장 실패는 무시 — 기록이 남지 않을 뿐 삽입은 이미 끝났다
  }
}
