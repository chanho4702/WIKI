import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Extension, type Editor } from "@tiptap/core";
import { Button, TextField, Tooltip } from "@chanho/react";
import { Copy, ExternalLink, FileText, Pencil, Unlink } from "lucide-react";
import type { WikiLinkTarget } from "../../lib/wikiLinks";
import { searchPageTitles } from "../../store/wikiStore";
import { useDismissablePopover } from "../../lib/useDismissablePopover";
import { looksLikeUrl, normalizeHref, openLinkEditor, registerLinkEditor } from "../lib/linkCommand";
import { selectionAnchor, useAnchoredPosition, type PopoverAnchor } from "./InlinePromptPopover";

/** Ctrl/⌘+K — 링크 팝오버 열기(화면 전용 단축키라 base.ts가 아니라 WikiEditor에 붙는다) */
export const LinkEditShortcut = Extension.create({
  name: "linkEditShortcut",
  addKeyboardShortcuts() {
    return { "Mod-k": () => openLinkEditor(this.editor) };
  },
});

/** 제목 검색 디바운스 — 타이핑마다 서버 검색이 나가지 않게 */
const SEARCH_DEBOUNCE_MS = 150;
const SEARCH_LIMIT = 6;

/** 앱 안 경로(/spaces/…)는 라우터 basename 아래에 있다 — 새 탭으로 열 때 붙여 준다 */
function hrefForOpen(href: string): string {
  if (href.startsWith("/spaces/")) return `${import.meta.env.BASE_URL.replace(/\/$/, "")}${href}`;
  return href;
}

function pageHref(spaceId: string, page: WikiLinkTarget): string {
  return `/spaces/${spaceId}/pages/${page.id}`;
}

export interface LinkEditPopoverProps {
  editor: Editor;
  spaceId: string;
  anchor: PopoverAnchor;
  /** 열 때의 기존 링크 주소(링크 위에서 열었으면) */
  initialHref: string;
  /** 선택 영역이 비어 있으면 표시 텍스트 입력을 함께 받는다 */
  needsText: boolean;
  onClose: () => void;
}

/**
 * 인라인 링크 팝오버(WIKI-1 B2) — 컨플루언스 링크 대화상자의 경량판.
 * 입력이 URL 모양이면 그 주소로, 아니면 이 스페이스의 문서 제목을 찾아 문서 링크로 넣는다.
 * 문서 링크는 기존 저장 문법만 쓴다: 표시 텍스트가 없으면 `[[제목]]`(이름이 바뀌어도 따라가는 칩),
 * 표시 텍스트·선택 영역이 있으면 `[텍스트](/spaces/…/pages/id)` — 보기 쪽이 [[ ]]를 바꾸는 모양과 같다.
 */
export function LinkEditPopover({ editor, spaceId, anchor, initialHref, needsText, onClose }: LinkEditPopoverProps) {
  const containerRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const noTriggerRef = useRef<HTMLElement>(null);
  const [target, setTarget] = useState(initialHref);
  const [text, setText] = useState("");
  const [results, setResults] = useState<WikiLinkTarget[]>([]);
  const [highlight, setHighlight] = useState(0);
  const pos = useAnchoredPosition(containerRef, anchor);
  const isSearch = target.trim().length > 0 && !looksLikeUrl(target);

  const close = useCallback(() => {
    onClose();
    if (!editor.isDestroyed) editor.commands.focus();
  }, [editor, onClose]);
  useDismissablePopover({ containerRef, triggerRef: noTriggerRef, open: true, onClose: close });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // 제목 검색 — 늦게 온 옛 응답이 새 결과를 덮지 않게 취소 플래그를 둔다
  useEffect(() => {
    if (!isSearch) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      searchPageTitles(spaceId, target.trim())
        .then((found) => {
          if (cancelled) return;
          setResults(found.slice(0, SEARCH_LIMIT));
          setHighlight(0);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isSearch, spaceId, target]);

  const applyHref = (href: string, fallbackText: string) => {
    const label = text.trim() || fallbackText;
    const chain = editor.chain().focus();
    if (needsText) {
      chain
        .insertContent({ type: "text", text: label, marks: [{ type: "link", attrs: { href } }] })
        .unsetMark("link")
        .run();
    } else {
      chain.extendMarkRange("link").setLink({ href }).run();
    }
    onClose();
  };

  const applyPage = (page: WikiLinkTarget) => {
    if (needsText && !text.trim()) {
      // 표시 텍스트가 없으면 위키 링크 칩 — 대상 문서 이름이 바뀌어도 보기 쪽이 다시 찾는다
      editor.chain().focus().insertContent({ type: "wikiLink", attrs: { title: page.title } }).insertContent(" ").run();
      onClose();
      return;
    }
    applyHref(pageHref(spaceId, page), page.title);
  };

  const submit = () => {
    if (isSearch) {
      const page = results[highlight];
      if (page) applyPage(page);
      return;
    }
    if (!target.trim()) {
      // 빈 주소로 적용 = 링크 해제(예전 prompt에서 빈 문자열을 넣던 흐름)
      if (!needsText) editor.chain().focus().extendMarkRange("link").unsetLink().run();
      onClose();
      return;
    }
    const href = normalizeHref(target);
    applyHref(href, target.trim());
  };

  const unlink = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onClose();
  };

  return (
    <form
      ref={containerRef}
      className="editor-inline-popover link-edit-popover"
      data-placement={pos.placement}
      style={{ left: pos.left, top: pos.top }}
      aria-label="링크"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextField
        ref={inputRef}
        size="compact"
        label="URL 또는 문서 검색"
        placeholder="https:// 붙여넣기 또는 문서 제목 검색"
        value={target}
        role="combobox"
        aria-expanded={isSearch}
        aria-controls="link-edit-results"
        aria-autocomplete="list"
        onChange={(e) => setTarget(e.target.value)}
        onKeyDown={(e) => {
          if (!isSearch || !results.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setHighlight((h) => (h + step + results.length) % results.length);
          }
        }}
      />
      {isSearch ? (
        <ul id="link-edit-results" className="link-edit-results editor-suggestion-list" role="listbox" aria-label="문서 검색 결과">
          {results.map((page, i) => (
            <li
              key={page.id}
              role="option"
              aria-label={page.title}
              aria-selected={i === highlight}
              className={`editor-suggestion-row${i === highlight ? " is-highlighted" : ""}`}
            >
              <button
                type="button"
                tabIndex={-1}
                aria-label={page.title}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyPage(page);
                }}
                onMouseMove={() => setHighlight(i)}
              >
                <span className="editor-suggestion-tile" aria-hidden="true">
                  <FileText size={16} />
                </span>
                <span className="editor-suggestion-text">
                  <span className="editor-suggestion-label">{page.title}</span>
                </span>
              </button>
            </li>
          ))}
          {results.length === 0 && (
            <li className="editor-suggestion-empty" role="presentation">
              <span className="editor-suggestion-empty-title">일치하는 문서가 없습니다</span>
            </li>
          )}
        </ul>
      ) : null}
      {needsText ? (
        <TextField
          size="compact"
          label="표시 텍스트 (선택)"
          placeholder="비우면 주소·문서 제목을 씁니다"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : null}
      <div className="editor-inline-popover-actions">
        {initialHref ? (
          <Button size="small" variant="subtle" onClick={unlink}>
            링크 해제
          </Button>
        ) : null}
        <Button size="small" variant="subtle" onClick={close}>
          취소
        </Button>
        <Button size="small" type="submit" disabled={isSearch ? results.length === 0 : !target.trim() && !initialHref}>
          적용
        </Button>
      </div>
    </form>
  );
}

/**
 * 커서가 링크 위에 있을 때 그 아래 뜨는 작은 링크 툴바(열기·편집·해제·복사) — 컨플루언스 링크 플로팅 툴바.
 * 선택 영역이 있을 때는 BubbleToolbar가 뜨므로 이 툴바는 빈 선택(캐럿)에서만 보인다.
 */
function LinkToolbar({ editor, anchor, href, onEdit }: { editor: Editor; anchor: PopoverAnchor; href: string; onEdit: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // 플로팅 툴바는 대상 아래 12px(05 §6)
  const pos = useAnchoredPosition(ref, anchor, 12);
  const btn = (label: string, icon: ReactNode, onClick: () => void) => (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        onMouseDown={(e) => {
          // 편집기 캐럿이 blur로 풀리지 않게 — 툴바가 사라지면 누른 동작도 사라진다
          e.preventDefault();
          onClick();
        }}
      >
        {icon}
      </button>
    </Tooltip>
  );
  return (
    <div
      ref={ref}
      className="link-toolbar"
      role="toolbar"
      aria-label="링크 도구"
      data-placement={pos.placement}
      style={{ left: pos.left, top: pos.top }}
    >
      <span className="link-toolbar-href" title={href}>
        {href}
      </span>
      <span className="link-toolbar-divider" aria-hidden="true" />
      {btn("새 탭에서 열기", <ExternalLink size={16} aria-hidden />, () => {
        window.open(hrefForOpen(href), "_blank", "noopener,noreferrer");
      })}
      {btn("링크 편집", <Pencil size={16} aria-hidden />, onEdit)}
      {btn("링크 복사", <Copy size={16} aria-hidden />, () => {
        void navigator.clipboard?.writeText(href).catch(() => {});
      })}
      {btn("링크 해제", <Unlink size={16} aria-hidden />, () => {
        editor.chain().focus().extendMarkRange("link").unsetLink().run();
      })}
    </div>
  );
}

/**
 * WikiEditor가 한 번 마운트한다 — 링크 팝오버 오픈 함수를 등록하고(Ctrl+K·툴바 링크 버튼),
 * 커서가 링크 위에 있으면 링크 툴바를 띄운다.
 */
export function LinkEditHost({ editor, spaceId }: { editor: Editor; spaceId: string }) {
  const [popover, setPopover] = useState<{ anchor: PopoverAnchor; href: string; needsText: boolean; key: number } | null>(null);
  const [toolbar, setToolbar] = useState<{ anchor: PopoverAnchor; href: string } | null>(null);

  useEffect(() => {
    const open = () => {
      const href = (editor.getAttributes("link").href as string | undefined) ?? "";
      // 링크 위 캐럿에서 열었으면 링크 전체를 선택해 고친다(표시 텍스트는 그대로)
      if (href && editor.state.selection.empty) editor.commands.extendMarkRange("link");
      const { empty } = editor.state.selection;
      setToolbar(null);
      setPopover((prev) => ({
        anchor: selectionAnchor(editor),
        href,
        needsText: empty,
        key: (prev?.key ?? 0) + 1,
      }));
    };
    return registerLinkEditor(editor, open);
  }, [editor]);

  // 링크 툴바 — 캐럿(빈 선택)이 링크 마크 위에 있고 편집기에 포커스가 있을 때만
  useEffect(() => {
    const update = () => {
      const { selection } = editor.state;
      if (!editor.isFocused || !editor.isEditable || !selection.empty || !editor.isActive("link")) {
        setToolbar(null);
        return;
      }
      const href = (editor.getAttributes("link").href as string | undefined) ?? "";
      if (!href) {
        setToolbar(null);
        return;
      }
      const anchor = selectionAnchor(editor);
      setToolbar((prev) =>
        prev && prev.href === href && prev.anchor.top === anchor.top && prev.anchor.left === anchor.left
          ? prev
          : { href, anchor },
      );
    };
    const hide = () => setToolbar(null);
    editor.on("transaction", update);
    editor.on("focus", update);
    editor.on("blur", hide);
    return () => {
      editor.off("transaction", update);
      editor.off("focus", update);
      editor.off("blur", hide);
    };
  }, [editor]);

  return (
    <>
      {popover ? (
        <LinkEditPopover
          key={popover.key}
          editor={editor}
          spaceId={spaceId}
          anchor={popover.anchor}
          initialHref={popover.href}
          needsText={popover.needsText}
          onClose={() => setPopover(null)}
        />
      ) : toolbar ? (
        <LinkToolbar editor={editor} anchor={toolbar.anchor} href={toolbar.href} onEdit={() => openLinkEditor(editor)} />
      ) : null}
    </>
  );
}
