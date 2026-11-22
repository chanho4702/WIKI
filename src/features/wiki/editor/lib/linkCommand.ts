import type { Editor } from "@tiptap/core";

/**
 * 링크 편집 열기 공용 진입점 — BubbleToolbar(선택 시 플로팅 툴바)·TopToolbar(상단 고정 툴바)·Ctrl+K가
 * 같은 인라인 링크 팝오버(`components/LinkEditPopover.tsx`)를 연다(WIKI-1 B2, 예전 window.prompt).
 *
 * 팝오버는 React 트리에 있고 이 함수를 부르는 쪽은 editor만 안다 — WikiEditor가 마운트한
 * `LinkEditHost`가 editor별 오픈 함수를 등록한다. 호스트가 없으면(헤드리스) 아무 것도 하지 않는다.
 */
type Opener = () => void;
const openers = new WeakMap<Editor, Opener>();

export function registerLinkEditor(editor: Editor, open: Opener): () => void {
  openers.set(editor, open);
  return () => {
    if (openers.get(editor) === open) openers.delete(editor);
  };
}

/** 링크 팝오버를 연다. 열었으면 true(Ctrl+K 키 처리 여부로 쓴다). */
export function openLinkEditor(editor: Editor): boolean {
  const open = openers.get(editor);
  if (!open) return false;
  open();
  return true;
}

/** 입력이 URL 모양인가 — 아니면 문서 제목 검색어로 본다. */
export function looksLikeUrl(input: string): boolean {
  const value = input.trim();
  if (!value || /\s/.test(value)) return false;
  return /^(https?:\/\/|mailto:|\/|#)/i.test(value) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(value);
}

/** 사용자가 친 URL을 링크 href로 — 스킴 없는 도메인(example.com)엔 https://를 붙인다. */
export function normalizeHref(input: string): string {
  const value = input.trim();
  // `//host`는 내부 경로가 아니라 프로토콜 상대 외부 주소다 — https://를 붙여 명시한다(리뷰 M5)
  if (/^\/\//.test(value)) return `https:${value}`;
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(value)) return value;
  return `https://${value}`;
}
