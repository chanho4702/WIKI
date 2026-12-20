/**
 * 댓글 입력칸의 간단 서식(WIKI-4) — 평문 textarea 위에서 마크다운을 감싸거나 줄 머리를 붙인다.
 * 댓글 본문은 페이지 본문과 같은 마크다운이고, 보기는 MarkdownView(raw HTML 없음)가 그린다.
 * 순수 함수라 화면 밖에서 검증한다 — 결과의 선택 구간은 적용 뒤 캐럿이 놓일 자리다.
 */
export interface TextEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export type CommentFormat = "bold" | "code" | "link" | "list";

const URL_LIKE = /^https?:\/\/\S+$/;
const LINK_PLACEHOLDER = "https://";

function wrap(edit: TextEdit, before: string, after: string, placeholder: string): TextEdit {
  const { value, selectionStart: start, selectionEnd: end } = edit;
  const selected = value.slice(start, end);
  // 이미 감싼 구간을 다시 누르면 벗긴다(토글)
  if (
    selected.length > 0 &&
    value.slice(start - before.length, start) === before &&
    value.slice(end, end + after.length) === after
  ) {
    return {
      value: value.slice(0, start - before.length) + selected + value.slice(end + after.length),
      selectionStart: start - before.length,
      selectionEnd: end - before.length,
    };
  }
  const inner = selected || placeholder;
  return {
    value: value.slice(0, start) + before + inner + after + value.slice(end),
    selectionStart: start + before.length,
    selectionEnd: start + before.length + inner.length,
  };
}

function link(edit: TextEdit): TextEdit {
  const { value, selectionStart: start, selectionEnd: end } = edit;
  const selected = value.slice(start, end);
  if (URL_LIKE.test(selected)) {
    // 주소를 골랐으면 라벨 자리를 선택해 바로 고쳐 쓰게 한다
    const label = "링크";
    return {
      value: `${value.slice(0, start)}[${label}](${selected})${value.slice(end)}`,
      selectionStart: start + 1,
      selectionEnd: start + 1 + label.length,
    };
  }
  const label = selected || "링크";
  const head = `${value.slice(0, start)}[${label}](`;
  return {
    value: `${head}${LINK_PLACEHOLDER})${value.slice(end)}`,
    selectionStart: head.length,
    selectionEnd: head.length + LINK_PLACEHOLDER.length,
  };
}

function list(edit: TextEdit): TextEdit {
  const { value, selectionStart: start, selectionEnd: end } = edit;
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = value.indexOf("\n", end);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const allListed = lines.every((line) => line.startsWith("- "));
  const changed = lines.map((line) => (allListed ? line.slice(2) : `- ${line}`)).join("\n");
  const delta = changed.length - (lineEnd - lineStart);
  const firstShift = allListed ? -2 : 2;
  return {
    value: value.slice(0, lineStart) + changed + value.slice(lineEnd),
    selectionStart: Math.max(lineStart, start + firstShift),
    selectionEnd: end + delta,
  };
}

export function applyCommentFormat(edit: TextEdit, format: CommentFormat): TextEdit {
  switch (format) {
    case "bold":
      return wrap(edit, "**", "**", "굵은 글씨");
    case "code":
      return wrap(edit, "`", "`", "코드");
    case "link":
      return link(edit);
    case "list":
      return list(edit);
  }
}

/**
 * 캐럿 앞의 `@검색어` — 줄 머리나 공백 뒤의 `@`부터 캐럿까지(공백·대괄호 없이 30자 이내).
 * 이메일(`a@b`)처럼 글자 바로 뒤의 `@`는 멘션으로 보지 않는다.
 */
export function mentionQueryAt(value: string, caret: number): { start: number; query: string } | null {
  const match = /(^|[\s(])@([^\s@[\]()]{0,30})$/.exec(value.slice(0, caret));
  if (!match) return null;
  return { start: caret - match[2].length - 1, query: match[2] };
}

/** `@검색어`를 멘션 문법으로 바꾸고 뒤에 공백 하나를 둔다. */
export function insertMention(value: string, start: number, caret: number, markdown: string): TextEdit {
  const after = value.slice(caret);
  const spacer = after.startsWith(" ") ? "" : " ";
  const next = value.slice(0, start) + markdown + spacer + after;
  const at = start + markdown.length + 1;
  return { value: next, selectionStart: at, selectionEnd: at };
}
