/**
 * 저장 안 된 편집의 로컬 복구본(WIKI-4) — 공동 편집이 꺼진 설치의 단독 편집 화면 전용.
 *
 * 서버에는 "게시 전 자동 저장" 경로가 없다(초안 자동 저장 API 없음, `collaboration-draft`는 공동 편집 세션의
 * 확정 경로). 그래서 입력 중인 제목·본문을 문서별로 브라우저에 디바운스 저장해 두고, 탭이 닫히거나 브라우저가
 * 죽은 뒤 다시 들어오면 "저장 안 된 변경 복구"를 제안한다. 저장·게시에 성공하면 지운다.
 *
 * 도메인 데이터가 아니라 클라이언트 임시 상태라 wikiStore가 아닌 lib에 둔다(최근 방문·별표와 같은 계열).
 * 문서 정체성을 담으므로 인스턴스 스코프 키를 쓴다(`scopedStorageKey`).
 *
 * **계정별이다** — 키에 로그인 사용자 id가 들어간다. 같은 브라우저를 쓰는 다른 사용자가 남의 미게시 편집을
 * 되살리지 않게(인스턴스 스코프는 설치를 가를 뿐 계정을 가르지 않는다). 신원을 모르면 키를 만들지 않는다.
 *
 * 관리 규칙: 7일이 지나면 버리고, 최대 {@link MAX_ENTRIES}개(오래된 것부터 버림), 한 건이
 * {@link MAX_CHARS}자를 넘으면 저장하지 않는다(저장소 한도를 다른 기능과 나눠 쓴다). 용량 초과면 만료된 것만
 * 비우고 한 번 더 시도한다 — 그래도 안 되면 **다른 복구본은 건드리지 않고** 실패로 알린다(남의 미저장 작업을
 * 지워 자리를 만들지 않는다). 저장 실패는 편집을 막지 않는다.
 */
import { scopedStorageKey } from "./storageKey";

const PREFIX = scopedStorageKey("wiki.localDraft.v1:");
export const LOCAL_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_ENTRIES = 20;
export const MAX_CHARS = 1_000_000;

export interface LocalDraft {
  title: string;
  body: string;
  /** 브라우저에 담은 시각(ISO) */
  savedAt: string;
  /** 편집을 시작한 서버 버전 — 복구 시 서버가 더 새로우면 경고한다. 새 문서는 null. */
  baseVersion: number | null;
}

export type LocalDraftSaveResult = "saved" | "too-large" | "failed";

/** 계정·문서별 키 — 기존 문서는 id, 새 문서는 스페이스·부모·프리필 제목으로 구분한다. */
export function localDraftKey(input: {
  userId: string;
  spaceId: string;
  pageId?: string;
  parentId?: string | null;
  title?: string | null;
}): string {
  const owner = `u:${input.userId}:`;
  if (input.pageId) return `${owner}page:${input.pageId}`;
  return `${owner}new:${input.spaceId}:${input.parentId ?? "root"}:${input.title ?? ""}`;
}

function isLocalDraft(value: unknown): value is LocalDraft {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.title === "string" &&
    typeof v.body === "string" &&
    typeof v.savedAt === "string" &&
    (v.baseVersion === null || typeof v.baseVersion === "number")
  );
}

function expired(draft: LocalDraft, now: number): boolean {
  const at = Date.parse(draft.savedAt);
  return Number.isNaN(at) || now - at > LOCAL_DRAFT_TTL_MS;
}

/** 저장소의 복구본 전부(키, 내용). 손상된 항목은 지운다. */
function entries(): Array<[string, LocalDraft]> {
  const out: Array<[string, LocalDraft]> = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(PREFIX)) continue;
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
        if (isLocalDraft(parsed)) out.push([key, parsed]);
        else localStorage.removeItem(key);
      } catch {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // 저장소를 못 쓰는 환경(사생활 보호 모드 등) — 복구 기능만 조용히 빠진다
  }
  return out;
}

/** 만료된 것과 상한을 넘는 오래된 것을 버린다. `keep`은 지금 쓰는 키라 남긴다. */
export function pruneLocalDrafts(now = Date.now(), keep?: string): void {
  const live: Array<[string, LocalDraft]> = [];
  for (const [key, draft] of entries()) {
    if (expired(draft, now)) localStorage.removeItem(key);
    else live.push([key, draft]);
  }
  live.sort((a, b) => b[1].savedAt.localeCompare(a[1].savedAt));
  let kept = 0;
  for (const [key] of live) {
    if (key === PREFIX + keep) continue;
    kept += 1;
    if (kept >= MAX_ENTRIES) localStorage.removeItem(key);
  }
}

export function readLocalDraft(key: string, now = Date.now()): LocalDraft | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isLocalDraft(parsed) || expired(parsed, now)) {
      localStorage.removeItem(PREFIX + key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalDraft(key: string, draft: Omit<LocalDraft, "savedAt">, now = Date.now()): LocalDraftSaveResult {
  if (draft.title.length + draft.body.length > MAX_CHARS) {
    clearLocalDraft(key); // 예전 복구본이 지금보다 옛 내용이라 남겨 두면 오히려 되돌린다
    return "too-large";
  }
  const value = JSON.stringify({ ...draft, savedAt: new Date(now).toISOString() } satisfies LocalDraft);
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    // 용량 초과 — 만료된 복구본만 비우고 한 번 더 시도한다. 살아 있는 남의 복구본은 지우지 않는다
    try {
      for (const [other, draft] of entries()) if (expired(draft, now)) localStorage.removeItem(other);
      localStorage.setItem(PREFIX + key, value);
    } catch {
      return "failed";
    }
  }
  pruneLocalDrafts(now, key);
  return "saved";
}

export function clearLocalDraft(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // 저장소를 못 쓰는 환경 — 지울 것도 없다
  }
}
