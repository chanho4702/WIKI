import { useLayoutEffect, useRef, useState } from "react";
import type { FocusEventHandler, KeyboardEvent, RefObject } from "react";
import { Button, TextArea, Tooltip } from "@chanho/react";
import { Bold, Code, Link2, List } from "lucide-react";
import type { User } from "../store/types";
import { filterMentionCandidates, mentionMarkdown } from "../lib/userMention";
import {
  type CommentFormat,
  type TextEdit,
  applyCommentFormat,
  insertMention,
  mentionQueryAt,
} from "../lib/commentFormatting";
import { SuggestionPopup, type SuggestionAnchor } from "../editor/components/SuggestionPopup";

const FORMATS: Array<{ format: CommentFormat; label: string; shortcut?: string; Icon: typeof Bold }> = [
  { format: "bold", label: "굵게", shortcut: "Ctrl+B", Icon: Bold },
  { format: "code", label: "인라인 코드", Icon: Code },
  { format: "link", label: "링크", Icon: Link2 },
  { format: "list", label: "글머리 기호 목록", Icon: List },
];

export interface CommentFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 멘션 후보 — 조직 디렉터리. 비면 `@` 자동완성이 뜨지 않는다. */
  users: User[];
  rows?: number;
  placeholder?: string;
  autoFocus?: boolean;
  /** 라벨을 스크린리더 전용으로 숨긴다(컨플 하단 작성기처럼 placeholder만 보이는 자리) */
  hideLabel?: boolean;
  /** 서식 버튼 줄을 보인다 — 접힌 한 줄 작성기에서는 숨긴다 */
  showToolbar?: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  onFocus?: FocusEventHandler<HTMLTextAreaElement>;
  /** 자동완성 목록이 열려 있으면 ↑↓·Enter·Tab·Esc는 목록이 먼저 쓰고 여기로 넘기지 않는다 */
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

/**
 * 댓글 입력칸(WIKI-4) — DS TextArea + 간단 서식 버튼 + `@` 멘션 자동완성.
 *
 * 본문은 마크다운 평문이다: 멘션은 편집기와 같은 저장 문법 `[@이름](user:id)`로 넣는다 — 서버 알림
 * (NotificationService MENTION 패턴)이 댓글 본문에서 같은 문법을 읽어 멘션 알림을 보낸다. 보기는
 * MarkdownView가 그린다(raw HTML 없음). 리치 편집기를 쓰지 않는 이유: 편집기 청크(TipTap)를 문서 보기
 * 화면에 끌어오지 않기 위해서다.
 */
export function CommentField({
  label,
  value,
  onChange,
  users,
  rows = 2,
  placeholder,
  autoFocus,
  hideLabel = false,
  showToolbar = true,
  textareaRef,
  onFocus,
  onKeyDown,
}: CommentFieldProps) {
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? ownRef;
  /** 값을 바꾼 뒤 놓을 캐럿 — 제어 컴포넌트라 값이 반영된 렌더 뒤에 옮긴다 */
  const pendingSelection = useRef<[number, number] | null>(null);
  const [mention, setMention] = useState<{ start: number; query: string; highlight: number } | null>(null);
  const [anchor, setAnchor] = useState<SuggestionAnchor | null>(null);

  const candidates = mention ? filterMentionCandidates(users, mention.query) : [];
  const listOpen = mention !== null && candidates.length > 0 && anchor !== null;
  /** 후보 범위로 자른 하이라이트 — 후보가 줄어도 Enter가 빈 자리를 고르지 않게(이중 방어) */
  const highlight = mention ? Math.min(mention.highlight, Math.max(0, candidates.length - 1)) : 0;

  useLayoutEffect(() => {
    const selection = pendingSelection.current;
    const el = ref.current;
    if (!selection || !el) return;
    pendingSelection.current = null;
    el.setSelectionRange(selection[0], selection[1]);
  });

  const syncMention = (text: string, caret: number | null) => {
    const found = caret === null || users.length === 0 ? null : mentionQueryAt(text, caret);
    if (!found) {
      setMention(null);
      return;
    }
    // 검색어가 바뀌면 후보가 달라진다 — 하이라이트를 처음으로(같은 검색어에서 캐럿만 움직였을 때만 유지)
    setMention((prev) => ({
      ...found,
      highlight: prev && prev.start === found.start && prev.query === found.query ? prev.highlight : 0,
    }));
    const rect = ref.current?.getBoundingClientRect();
    setAnchor(rect ? { top: rect.top, bottom: rect.bottom, left: rect.left } : null);
  };

  const commit = (edit: TextEdit) => {
    pendingSelection.current = [edit.selectionStart, edit.selectionEnd];
    onChange(edit.value);
  };

  const currentEdit = (): TextEdit => {
    const el = ref.current;
    return {
      value,
      selectionStart: el?.selectionStart ?? value.length,
      selectionEnd: el?.selectionEnd ?? value.length,
    };
  };

  const format = (kind: CommentFormat) => {
    commit(applyCommentFormat(currentEdit(), kind));
    setMention(null);
    ref.current?.focus();
  };

  const pick = (index: number) => {
    const user = candidates[index];
    const el = ref.current;
    if (!user || !mention) return;
    commit(insertMention(value, mention.start, el?.selectionStart ?? value.length, mentionMarkdown(user)));
    setMention(null);
    el?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (listOpen && mention) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setMention({ ...mention, highlight: (highlight + step + candidates.length) % candidates.length });
        return;
      }
      if ((event.key === "Enter" && !event.ctrlKey && !event.metaKey) || event.key === "Tab") {
        event.preventDefault();
        pick(highlight);
        return;
      }
      if (event.key === "Escape") {
        // 목록만 닫는다 — 입력칸의 Esc(수정·답글 취소)까지 가지 않게
        event.preventDefault();
        event.stopPropagation();
        setMention(null);
        return;
      }
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "b") {
      event.preventDefault();
      format("bold");
      return;
    }
    onKeyDown?.(event);
  };

  return (
    <div className={`comment-field${hideLabel ? " comment-field--hidden-label" : ""}`}>
      {showToolbar ? (
        <div className="comment-field-toolbar" role="toolbar" aria-label={`${label} 서식`}>
          {FORMATS.map(({ format: kind, label: name, shortcut, Icon }) => (
            <Tooltip key={kind} content={shortcut ? `${name} (${shortcut})` : name}>
              <Button
                type="button"
                size="small"
                variant="subtle"
                iconOnly
                aria-label={name}
                // 버튼을 눌러도 입력칸의 선택이 풀리지 않게 — 선택 구간을 감싸야 한다
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => format(kind)}
              >
                <Icon size={14} aria-hidden="true" />
              </Button>
            </Tooltip>
          ))}
        </div>
      ) : null}
      <TextArea
        ref={ref}
        label={label}
        rows={rows}
        placeholder={placeholder}
        value={value}
        autoFocus={autoFocus}
        aria-autocomplete={users.length > 0 ? "list" : undefined}
        onFocus={onFocus}
        onChange={(e) => {
          onChange(e.target.value);
          syncMention(e.target.value, e.target.selectionStart);
        }}
        onSelect={(e) => syncMention(e.currentTarget.value, e.currentTarget.selectionStart)}
        onBlur={() => setMention(null)}
        onKeyDown={handleKeyDown}
      />
      {listOpen && mention && anchor ? (
        <SuggestionPopup
          ariaLabel="멘션할 사람"
          items={candidates.map((u) => ({ id: u.id, label: u.name }))}
          highlight={highlight}
          anchor={anchor}
          onPick={pick}
          onHover={(index) => setMention({ ...mention, highlight: index })}
        />
      ) : null}
    </div>
  );
}
