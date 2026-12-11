import type { ReactNode } from "react";

/**
 * 스페이스 타일(Work 리디자인 D10) — 둥근 사각형 안에 스페이스 이니셜(또는 아이콘). 색은 진한 면 대신
 * 부드러운 틴트 6종(연보라·노랑·초록·빨강·청록·회색) 중 하나다. 스페이스에는 저장된 색이 없으므로
 * id에서 결정론적으로 고른다 — 같은 스페이스는 어느 화면에서나 같은 색이다.
 * 장식이다: 접근 이름은 옆의 스페이스 이름이 맡는다(aria-hidden).
 */
export const SPACE_TILE_TONES = ["lavender", "yellow", "green", "red", "teal", "gray"] as const;
export type SpaceTileTone = (typeof SPACE_TILE_TONES)[number];

export function spaceTileTone(seed: string): SpaceTileTone {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return SPACE_TILE_TONES[hash % SPACE_TILE_TONES.length];
}

/**
 * 타일 글자 — 라틴 여러 단어면 앞 두 단어의 머리글자("Agent Platform" → "AP"), 그 밖에는 첫 글자 하나
 * ("개발 위키" → "개"). 한글 두 글자는 24px 타일에서 읽히지 않는다.
 */
export function spaceInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const latin = /^[A-Za-z]/;
  if (words.length > 1 && latin.test(words[0]) && latin.test(words[1])) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return Array.from(words[0])[0].toUpperCase();
}

export interface SpaceTileProps {
  /** 색을 고르는 기준 — 스페이스 id */
  id: string;
  /** 이니셜을 만들 스페이스 이름 */
  name: string;
  /** small 24px(목록) · medium 32px(머리) */
  size?: "small" | "medium";
  /** 이니셜 대신 넣을 아이콘(예: 최근 문서 카드의 문서 아이콘) */
  icon?: ReactNode;
  className?: string;
}

export function SpaceTile({ id, name, size = "small", icon, className }: SpaceTileProps) {
  const cls = ["space-tile", `space-tile--${size}`, `space-tile--${spaceTileTone(id)}`, className]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={cls} aria-hidden="true">
      {icon ?? spaceInitials(name)}
    </span>
  );
}
