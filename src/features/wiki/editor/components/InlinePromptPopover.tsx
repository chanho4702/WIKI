import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { posToDOMRect, type Editor } from "@tiptap/core";
import { Button, TextField } from "@chanho/react";
import { useDismissablePopover } from "../../lib/useDismissablePopover";

/**
 * 편집기 안 작은 입력 팝오버(WIKI-1 B2) — `window.prompt`/`alert` 대체.
 *
 * 슬래시 항목의 `run(editor)`은 editor만 받아 React UI를 직접 열 수 없다. 그래서 WikiEditor가
 * `InlinePromptHost`를 한 번 마운트해 editor별 오픈 함수를 등록하고, 항목은 `openInlinePrompt`로
 * 요청만 보낸다(이모지 피커의 action 마커처럼 호출부마다 분기를 늘리지 않아도 InsertMenu·슬래시
 * 양쪽이 그대로 동작한다).
 */
export interface InlinePromptRequest {
  /** 입력 필드 라벨(접근 가능 이름이자 화면 라벨) */
  label: string;
  placeholder?: string;
  /** 확인 버튼 문구 @default "삽입" */
  submitLabel?: string;
  initialValue?: string;
  /** 제출 처리 — 오류 문구를 돌려주면 필드 아래에 보이고 팝오버는 열린 채 남는다. null이면 성공(닫힘). */
  onSubmit: (value: string) => string | null;
}

/** 팝오버 위치 기준 — 캐럿/선택 영역의 위·아래 경계와 왼쪽 */
export interface PopoverAnchor {
  top: number;
  bottom: number;
  left: number;
}

type Opener = (request: InlinePromptRequest) => void;
const openers = new WeakMap<Editor, Opener>();

/** 등록된 호스트가 있으면 팝오버를 연다. 호스트가 없으면(헤드리스 편집기) false — 아무 것도 하지 않는다. */
export function openInlinePrompt(editor: Editor, request: InlinePromptRequest): boolean {
  const open = openers.get(editor);
  if (!open) return false;
  open(request);
  return true;
}

/** 테스트·호스트 전용 — 오픈 함수를 등록하고 해제 함수를 돌려준다. */
export function registerInlinePromptHost(editor: Editor, open: Opener): () => void {
  openers.set(editor, open);
  return () => {
    if (openers.get(editor) === open) openers.delete(editor);
  };
}

/** 현재 선택 영역의 화면 경계 — 팝오버 기준점 */
export function selectionAnchor(editor: Editor): PopoverAnchor {
  const { from, to } = editor.state.selection;
  try {
    const rect = posToDOMRect(editor.view, from, to);
    return { top: rect.top, bottom: rect.bottom, left: rect.left };
  } catch {
    // 레이아웃이 없는 환경(jsdom·분리된 편집기)에서는 좌표를 못 잰다 — 편집기 상자 기준으로 폴백
    const box = editor.view.dom.getBoundingClientRect();
    return { top: box.top, bottom: box.top, left: box.left };
  }
}

/** 선택 영역과 팝오버 사이 간격 — 메뉴와 같은 8px(05 §1.2) */
const GAP = 8;
const MARGIN = 8;

/**
 * 고정 위치 팝오버의 뷰포트 보정 — SuggestionPopup과 같은 규칙(아래 우선, 모자라면 위로 뒤집기,
 * 가로 clamp). 뒤집혔는지(placement)를 돌려줘 등장 모션 방향을 맞춘다.
 */
export function useAnchoredPosition(ref: RefObject<HTMLElement | null>, anchor: PopoverAnchor, gap = GAP) {
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + gap, placement: "bottom" as "bottom" | "top" });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    let top = anchor.bottom + gap;
    let placement: "bottom" | "top" = "bottom";
    if (top + height > vh - MARGIN) {
      const above = anchor.top - gap - height;
      if (above >= MARGIN) {
        top = above;
        placement = "top";
      } else {
        top = Math.max(MARGIN, vh - MARGIN - height);
      }
    }
    const left = Math.max(MARGIN, Math.min(anchor.left, vw - MARGIN - width));
    setPos((prev) =>
      prev.top === top && prev.left === left && prev.placement === placement ? prev : { top, left, placement },
    );
  });
  return pos;
}

export interface InlinePromptPopoverProps {
  request: InlinePromptRequest;
  anchor: PopoverAnchor;
  /** 닫기 — submitted=true면 제출 성공으로 닫힌 것 */
  onClose: (submitted: boolean) => void;
}

export function InlinePromptPopover({ request, anchor, onClose }: InlinePromptPopoverProps) {
  const containerRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Esc 뒤 포커스 복귀는 호스트(onClose)가 편집기로 돌린다 — 훅이 입력으로 되돌리지 않게 빈 ref를 준다
  const noTriggerRef = useRef<HTMLElement>(null);
  const [value, setValue] = useState(request.initialValue ?? "");
  const [error, setError] = useState<string | null>(null);
  const pos = useAnchoredPosition(containerRef, anchor);
  const cancel = useCallback(() => onClose(false), [onClose]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // 외부 클릭·Esc·Tab-out으로 닫는다.
  useDismissablePopover({ containerRef, triggerRef: noTriggerRef, open: true, onClose: cancel });

  const submit = () => {
    if (!value.trim()) {
      cancel();
      return;
    }
    const message = request.onSubmit(value);
    if (message) {
      setError(message);
      inputRef.current?.focus();
      return;
    }
    onClose(true);
  };

  return (
    <form
      ref={containerRef}
      className="editor-inline-popover"
      data-placement={pos.placement}
      style={{ left: pos.left, top: pos.top }}
      aria-label={request.label}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextField
        ref={inputRef}
        size="compact"
        label={request.label}
        placeholder={request.placeholder}
        value={value}
        error={error ?? undefined}
        onChange={(e) => {
          setValue(e.target.value);
          if (error) setError(null);
        }}
      />
      <div className="editor-inline-popover-actions">
        <Button size="small" variant="subtle" onClick={cancel}>
          취소
        </Button>
        <Button size="small" type="submit" disabled={!value.trim()}>
          {request.submitLabel ?? "삽입"}
        </Button>
      </div>
    </form>
  );
}

/** WikiEditor가 한 번 마운트한다 — editor별 오픈 함수를 등록하고 열린 요청을 그린다. */
export function InlinePromptHost({ editor }: { editor: Editor }) {
  const [state, setState] = useState<{ request: InlinePromptRequest; anchor: PopoverAnchor; key: number } | null>(null);

  useEffect(
    () =>
      registerInlinePromptHost(editor, (request) => {
        setState((prev) => ({ request, anchor: selectionAnchor(editor), key: (prev?.key ?? 0) + 1 }));
      }),
    [editor],
  );

  if (!state) return null;
  return (
    <InlinePromptPopover
      key={state.key}
      request={state.request}
      anchor={state.anchor}
      onClose={(submitted) => {
        setState(null);
        // 취소로 닫혀도 캐럿을 편집기로 돌려 바로 이어 쓰게 한다(제출 성공은 onSubmit 체인이 이미 포커스함)
        if (!submitted && !editor.isDestroyed) editor.commands.focus();
      }}
    />
  );
}
