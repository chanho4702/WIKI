import type { User } from "../store/types";

/** `user:123` href → "123". 멘션이 아니면 null. */
export function mentionUserIdFromHref(href: string | null | undefined): string | null {
  if (!href) return null;
  return /^user:(\d+)$/.exec(href)?.[1] ?? null;
}

/** 이름의 문법 충돌 문자 제거 — `[`/`]`는 링크 라벨을, 개행은 인라인을 깨뜨린다. */
export function sanitizeMentionName(name: string): string {
  return name.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
}

const MAX_MENTION_SUGGESTIONS = 8;

/**
 * 멘션 후보 — 이름 부분일치. 링크 라벨을 깨뜨리는 이름([, ], 개행)은 후보에서 제외한다.
 * 편집기(@tiptap 확장)와 댓글 입력칸이 같은 규칙을 쓴다 — 댓글 쪽이 편집기 청크를 끌어오지 않게 lib에 둔다.
 */
export function filterMentionCandidates(users: User[], query: string): User[] {
  const q = query.toLowerCase();
  return users
    .filter((u) => !/[[\]\n]/.test(u.name))
    .filter((u) => u.name.toLowerCase().includes(q))
    .slice(0, MAX_MENTION_SUGGESTIONS);
}

/** 멘션 저장 문법 — `[@이름](user:id)`. 서버 알림(MENTIONED)이 같은 문법을 읽는다. */
export function mentionMarkdown(user: Pick<User, "id" | "name">): string {
  return `[@${sanitizeMentionName(user.name)}](user:${user.id})`;
}
