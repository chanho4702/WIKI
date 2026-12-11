import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Plus, Search } from "lucide-react";
import { Tooltip } from "@chanho/react";
import { buildSlashMenuEntries, isSlashItemAvailable, type SlashItem } from "../extensions/slashMenu";
import { useDismissablePopover } from "../../lib/useDismissablePopover";
import { loadSlashRecents, recordSlashRecent } from "../../lib/slashRecents";
import { SuggestionRows } from "./SuggestionPopup";

/**
 * 요소 브라우저(컨플루언스 "삽입" 메뉴 스타일) — TopToolbar 끝의 + 버튼을 누르면 SLASH_ITEMS를
 * 라벨+설명 2줄로 나열하는 팝오버가 뜬다. 슬래시 메뉴(에디터 안에서 "/"로 여는 것)와 동일한
 * 항목 데이터를 재사용하되, 진입점은 마우스만으로도 쓸 수 있는 버튼이라는 점이 다르다.
 *
 * 포커스 정책 — WikiLayout.tsx의 사이드바 토글 패턴(트리거 ref + 닫힘 시 재포커스)을 참고하되,
 * "닫히는 이유"에 따라 되돌릴 곳이 다르다.
 * - Escape(키보드로 닫음): 트리거(+) 버튼으로 포커스를 되돌린다 — 키보드 사용자가 위치를 잃지 않도록.
 * - 외부 클릭으로 닫힘: 포커스를 강탈하지 않는다 — preventDefault 없이 그냥 닫기만 하면, 클릭
 *   대상(다른 툴바 버튼, 에디터 본문 등)이 자연스럽게 포커스/캐럿을 받는다. 여기서 트리거로
 *   강제로 되돌리면 "다른 버튼을 클릭했는데 포커스는 + 버튼에 있다"거나 "에디터 본문을 클릭했는데
 *   캐럿이 안 놓인다" 같은 회귀가 생긴다(리뷰 반영 — 이전엔 preventDefault + 강제 focus였다).
 * - 항목 선택으로 닫힘: 에디터로 포커스를 보낸다(바로 이어서 타이핑하도록).
 */
export interface InsertMenuProps {
  editor: Editor;
  /** action: "openEmoji" 항목(이모지) 선택 시 호출 — TopToolbar가 EmojiPicker의 open 상태를 연다.
   * slashMenu.ts의 Suggestion command와 동일한 분기를 여기서도 둔다(InsertMenu는 SLASH_ITEMS를
   * 그대로 재사용하므로 "이모지" 항목이 이 팝오버에도 그대로 노출되기 때문). */
  onOpenEmoji?: () => void;
  onUploadImage?: () => void;
  /** action: "uploadFile" 항목(파일 첨부, N9) 선택 시 형식 제한 없는 파일 선택기를 연다 */
  onUploadFile?: () => void;
}

export function InsertMenu({ editor, onOpenEmoji, onUploadImage, onUploadFile }: InsertMenuProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 슬래시 메뉴와 같은 행·그룹(WIKI-1 B1) — 빈 검색어면 최근 사용 + 그룹, 검색어가 있으면 관련도 순.
  // 요소 브라우저는 설명도 검색한다(W7 T2) — 마우스로 둘러보는 UI라 발견성이 우선이다.
  // editor를 넘겨 매크로 삽입이 막힌 동안(이전 스키마 공동 편집 참여자, WIKI-1)에는 그 항목을 숨긴다
  const entries = open
    ? buildSlashMenuEntries(query, { recents: loadSlashRecents(), withDescription: true, editor })
    : [];
  const items = entries.map((e) => e.item);
  const listRef = useRef<HTMLUListElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setHighlight(0);
  }, []);

  // 열릴 때마다 필터 입력에 포커스 — 브리프 지시(placeholder "요소 검색", 열릴 때 포커스)
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // 외부 클릭/Escape/Tab-out 닫기 — 공용 훅(useDismissablePopover.ts)에 위임한다. 트리거 버튼도
  // 컨테이너 안에 있으므로, 버튼 자체를 누른 mousedown은 "안"으로 판정돼 무시되고 onClick 토글로만
  // 처리된다. 외부 클릭은 preventDefault 없이 닫기만 한다 — 다른 툴바 버튼이나 에디터 본문
  // (contenteditable)을 클릭했을 때 그 대상이 정상적으로 포커스/캐럿을 받아야 하기 때문이다.
  useDismissablePopover({ containerRef, triggerRef, open, onClose: close });

  // 키보드 순회가 스크롤을 따라가게(SuggestionPopup과 같은 규칙) — 그룹 첫 행이면 헤더까지 보이게 한다
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`);
    if (!row) return;
    const section = row.closest<HTMLElement>(".editor-suggestion-section");
    const target = section && section.querySelector("[data-index]") === row ? section : row;
    target.scrollIntoView?.({ block: "nearest" });
  }, [highlight]);

  const select = (item: SlashItem) => {
    close();
    if (!isSlashItemAvailable(item, editor)) return;
    recordSlashRecent(item.id);
    if (item.action === "openEmoji") {
      onOpenEmoji?.();
      return;
    }
    if (item.action === "uploadImage") {
      onUploadImage?.();
      return;
    }
    if (item.action === "uploadFile") {
      onUploadFile?.();
      return;
    }
    // 슬래시 메뉴의 command 핸들러와 동일하게, item.run 전에 에디터 포커스를 보장한다 —
    // 이미지처럼 prompt를 취소할 수 있는 run은 그 경우 focus를 안 걸 수 있기 때문이다.
    editor.chain().focus().run();
    item.run(editor);
  };

  // Escape는 더 이상 여기서 처리하지 않는다 — useDismissablePopover가 컨테이너 전체 keydown으로
  // 승격해 처리한다(닫기 + 트리거 재포커스).
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length) setHighlight((h) => (h + 1) % items.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) setHighlight((h) => (h - 1 + items.length) % items.length);
      return;
    }
    if (e.key === "Home" || e.key === "End") {
      // 검색어 안에서 캐럿을 옮기는 키이기도 하다 — 검색어가 비어 있을 때만 목록 이동으로 쓴다
      if (query || !items.length) return;
      e.preventDefault();
      setHighlight(e.key === "Home" ? 0 : items.length - 1);
      return;
    }
    if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      if (items.length) {
        setHighlight((h) => (e.key === "PageDown" ? Math.min(h + 5, items.length - 1) : Math.max(h - 5, 0)));
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const item = items[highlight];
      if (item) select(item);
    }
  };

  return (
    <div className="insert-menu" ref={containerRef}>
      <Tooltip content="요소 삽입">
        <button
          type="button"
          ref={triggerRef}
          aria-label="요소 삽입"
          aria-expanded={open}
          aria-haspopup="listbox"
          className="insert-menu-trigger"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <Plus size={16} aria-hidden />
          {/* 글자 + "/" 힌트 — 본문에서 /로도 같은 메뉴가 열린다는 것을 툴바가 알려 준다(명세 §6.3) */}
          <span className="insert-menu-trigger-text" aria-hidden="true">
            삽입<kbd>/</kbd>
          </span>
        </button>
      </Tooltip>
      {open && (
        <div className="insert-menu-popover">
          {/* 검색창은 상단 고정, 목록만 스크롤한다 */}
          <div className="insert-menu-search">
            <Search size={14} aria-hidden className="insert-menu-search-icon" />
            <input
              ref={inputRef}
              type="text"
              className="insert-menu-filter"
              placeholder="요소 검색"
              aria-label="요소 검색"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={handleInputKeyDown}
            />
          </div>
          <ul ref={listRef} className="insert-menu-list editor-suggestion-list" role="listbox" aria-label="요소 삽입 메뉴">
            <SuggestionRows
              items={items}
              groups={entries.map((e) => e.group)}
              highlight={highlight}
              idPrefix="insert-menu"
              onPick={(i) => select(items[i])}
              onHover={setHighlight}
            />
            {items.length === 0 && (
              <li className="editor-suggestion-empty" role="presentation">
                <span className="editor-suggestion-empty-title">일치하는 요소가 없습니다</span>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
