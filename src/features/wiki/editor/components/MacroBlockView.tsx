import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import katex from "katex";
import { Tooltip } from "@chanho/react";
import { Copy, FileInput, History, ListTree, Settings2, Sigma, Table2, Tags, Trash2, type LucideIcon } from "lucide-react";
import { PagesByLabel, RecentlyUpdated } from "../../components/ContentMacros";
import { PropertiesReport } from "../../components/PropertiesReport";
import { ExcerptInclude } from "../../components/ExcerptInclude";
import { MarkdownView } from "../../components/MarkdownView";
import { parseRecentlyUpdatedLimit } from "../../lib/remarkContentMacros";
import {
  afterEditorFocusSettles,
  consumePendingMacroConfig,
  isMacroInsertionBlocked,
  subscribeMacroInsertionBlocked,
  macroHasConfig,
  subscribeMacroConfig,
  type MacroAttrs,
  type MacroKind,
} from "../extensions/macroBlock";
import { useEditorEditable } from "../editableContext";
import { MacroConfigPopover, type MacroCloseReason } from "./MacroConfigPopover";

/**
 * 편집기 안 매크로 블록의 표시(WIKI-1 A2) — 컨플루언스 extension 프레임.
 *
 * - 평상시: 보기 화면과 같은 컴포넌트로 실제 미리보기를 그린다(ContentMacros·PropertiesReport·
 *   ExcerptInclude·KaTeX). 저장 문법이 같으니 결과도 같아야 한다.
 * - 호버: 1px 테두리(border-input) + 블록 위 왼쪽 이름표(누르면 설정). 선택(NodeSelection): 2px 선택
 * 테두리 + 블록 아래 12px 플로팅 툴바 [편집 | 복제 | 삭제] (05 §2·§6).
 * - 미리보기 안 링크는 편집 중 이동하지 않는다 — 누르면 블록이 선택될 뿐이다.
 */

/** NodeView는 EditorContent 트리 안의 포털이라 컨텍스트로 받는다 — 노드 속성에 넣으면 저장 문법이 된다. */
export const MacroEditorContext = createContext<{ spaceId: string | null }>({ spaceId: null });

export const MACRO_META: Record<MacroKind, { label: string; icon: LucideIcon }> = {
  toc: { label: "목차", icon: ListTree },
  pagesByLabel: { label: "라벨별 문서 목록", icon: Tags },
  recentlyUpdated: { label: "최근 업데이트", icon: History },
  propertiesReport: { label: "속성 보고서", icon: Table2 },
  excerptInclude: { label: "발췌 포함", icon: FileInput },
  math: { label: "수식", icon: Sigma },
};

/** 값이 비어 있을 때의 안내(점선 상자) — 가짜 기본값 대신 무엇을 정해야 하는지 말한다. */
const EMPTY_HINT: Partial<Record<MacroKind, string>> = {
  pagesByLabel: "라벨을 선택하세요",
  propertiesReport: "라벨을 선택하세요",
  excerptInclude: "가져올 문서를 선택하세요",
  math: "수식을 입력하세요",
};

interface HeadingRef {
  level: number;
  text: string;
  pos: number;
}

function collectHeadings(doc: ProseMirrorNode): HeadingRef[] {
  const out: HeadingRef[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "heading" && node.attrs.level <= 3 && node.textContent.trim()) {
      out.push({ level: node.attrs.level as number, text: node.textContent, pos });
    }
    return true;
  });
  return out;
}

/** `::toc` 라이브 목차 — 문서가 바뀌면 즉시 다시 그리고, 항목을 누르면 그 제목으로 커서를 옮긴다. */
function LiveToc({ editor }: { editor: Editor }) {
  const [headings, setHeadings] = useState(() => collectHeadings(editor.state.doc));
  useEffect(() => {
    const update = () => setHeadings(collectHeadings(editor.state.doc));
    editor.on("update", update);
    return () => {
      editor.off("update", update);
    };
  }, [editor]);

  if (headings.length === 0) {
    return (
      <nav className="page-toc page-toc--inline toc-live" aria-label="목차 미리보기">
        <p className="page-toc-empty">제목을 추가하면 목차가 만들어집니다.</p>
      </nav>
    );
  }
  const go = (heading: HeadingRef) => {
    const view = editor.view;
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(heading.pos + 1))));
    const dom = view.domAtPos(heading.pos + 1).node;
    const el = dom instanceof HTMLElement ? dom : dom.parentElement;
    el?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    view.focus();
  };
  return (
    <nav className="page-toc page-toc--inline toc-live" aria-label="목차 미리보기">
      <ul>
        {headings.map((heading) => (
          <li key={`${heading.pos}`} className={`page-toc-level-${heading.level}`}>
            {/* 버튼이라 ProseMirror가 클릭을 가로채지 않는다(링크면 블록 선택으로 먹힌다) */}
            <button type="button" className="toc-live-item" onClick={() => go(heading)}>
              {heading.text}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** KaTeX 미리보기 — 오류면 원문 + 오류 문구(빨간 테두리). 성공 렌더는 보기 화면과 같은 경로(MarkdownView). */
export function MathPreview({ latex }: { latex: string }) {
  if (!latex.trim()) return <div className="macro-block-empty">{EMPTY_HINT.math}</div>;
  let error: string | null = null;
  try {
    katex.renderToString(latex, { displayMode: true, throwOnError: true });
  } catch (e) {
    error = e instanceof Error ? e.message.replace(/^KaTeX parse error:\s*/, "") : "수식을 해석할 수 없습니다";
  }
  if (error) {
    return (
      <div className="macro-math-error" role="alert">
        <code className="macro-math-error-source">{latex}</code>
        <span className="macro-math-error-message">수식 오류: {error}</span>
      </div>
    );
  }
  return <MarkdownView markdown={`$$\n${latex}\n$$`} />;
}

function MacroPreview({ attrs, editor, spaceId }: { attrs: MacroAttrs; editor: Editor; spaceId: string | null }) {
  const value = attrs.value.trim();
  if (attrs.kind === "toc") return <LiveToc editor={editor} />;
  if (attrs.kind === "math") return <MathPreview latex={attrs.value} />;
  const hint = EMPTY_HINT[attrs.kind];
  if (hint && !value) return <div className="macro-block-empty">{hint}</div>;
  if (!spaceId) return <div className="macro-block-empty">스페이스 안에서만 미리 볼 수 있습니다</div>;
  switch (attrs.kind) {
    case "pagesByLabel":
      return <PagesByLabel label={value} spaceId={spaceId} />;
    case "recentlyUpdated":
      return <RecentlyUpdated spaceId={spaceId} limit={parseRecentlyUpdatedLimit(attrs.limit === null ? null : String(attrs.limit))} />;
    case "propertiesReport":
      return <PropertiesReport label={value} spaceId={spaceId} />;
    case "excerptInclude":
      return (
        <ExcerptInclude
          title={value}
          spaceId={spaceId}
          render={(md) => <MarkdownView markdown={md} spaceId={spaceId} depth={1} />}
        />
      );
    default:
      return null;
  }
}

function ToolbarButton({ label, icon, onClick, danger }: { label: string; icon: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <Tooltip content={label} side="top">
      <button
        type="button"
        className={danger ? "macro-toolbar-btn is-danger" : "macro-toolbar-btn"}
        aria-label={label}
        // 에디터 포커스·노드 선택을 유지한다(mousedown 기본 동작이 포커스를 옮긴다)
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {icon}
      </button>
    </Tooltip>
  );
}

export function MacroBlockView({ node, editor, getPos, selected }: NodeViewProps) {
  const attrs = node.attrs as MacroAttrs;
  const meta = MACRO_META[attrs.kind] ?? MACRO_META.toc;
  const Icon = meta.icon;
  const { spaceId } = useContext(MacroEditorContext);
  const [configOpen, setConfigOpen] = useState(false);
  const editable = useEditorEditable(editor);
  const hasConfig = macroHasConfig(attrs.kind) && editable;
  // 복제는 새 노드를 만든다 — 공동 편집 방에 이전 스키마 참여자가 있어 삽입이 막힌 동안은 숨긴다(리뷰 M3)
  const canDuplicate = !useSyncExternalStore(
    useCallback((listener: () => void) => subscribeMacroInsertionBlocked(editor, listener), [editor]),
    () => isMacroInsertionBlocked(editor),
  );
  const hasConfigRef = useRef(hasConfig);
  hasConfigRef.current = hasConfig;

  // getPos는 NodeView가 갱신될 때마다 새 함수로 온다 — 구독 effect가 그때마다 다시 돌면 예약해 둔
  // "설정 열기"가 취소된다(실브라우저에서 슬래시 삽입 직후 선택·포커스 갱신이 그랬다). ref로 최신값만 읽는다.
  const getPosRef = useRef(getPos);
  getPosRef.current = getPos;
  const position = useCallback((): number | null => {
    const current = getPosRef.current;
    const pos = typeof current === "function" ? current() : undefined;
    return typeof pos === "number" ? pos : null;
  }, []);

  // 설정 열기 요청 — 슬래시 삽입 직후(마운트 전 요청)와 Enter(마운트 후 요청) 둘 다 받는다
  useEffect(() => {
    // 요청은 "실제로 열 때" 소비한다 — 예약 중에 NodeView가 다시 마운트되면(편집기 재렌더) 새 인스턴스가
    // 같은 요청을 이어받는다. 먼저 소비하고 예약만 걸어 두면 언마운트 정리에서 요청이 사라진다.
    let cancelOpen: (() => void) | null = null;
    const schedule = () => {
      cancelOpen?.();
      cancelOpen = afterEditorFocusSettles(() => {
        const pos = position();
        if (pos !== null && hasConfigRef.current && consumePendingMacroConfig(editor, pos)) setConfigOpen(true);
      });
    };
    schedule();
    const unsubscribe = subscribeMacroConfig(editor, (requested) => {
      if (requested === position()) schedule();
    });
    return () => {
      cancelOpen?.();
      unsubscribe();
    };
  }, [editor, position]);

  const selectSelf = () => {
    const pos = position();
    if (pos === null) return;
    editor.chain().setNodeSelection(pos).focus().run();
  };

  const updateAttrs = (patch: Partial<Omit<MacroAttrs, "kind">>) => {
    const pos = position();
    if (pos === null) return;
    const current = editor.state.doc.nodeAt(pos);
    if (!current || current.type.name !== node.type.name) return;
    let tr = editor.state.tr;
    // 설정을 고친 블록은 표준 지시자(이스케이프 없음)로 쓴다 — 보기 쪽이 그대로 읽는 형태
    const next = { ...patch, escaped: false };
    let changed = false;
    for (const [key, value] of Object.entries(next)) {
      if (current.attrs[key] === value) continue;
      tr = tr.setNodeAttribute(pos, key, value);
      changed = true;
    }
    if (changed) editor.view.dispatch(tr);
  };

  const remove = () => {
    const pos = position();
    if (pos === null) return;
    const current = editor.state.doc.nodeAt(pos);
    if (!current) return;
    editor.chain().focus().deleteRange({ from: pos, to: pos + current.nodeSize }).run();
  };

  const duplicate = () => {
    if (isMacroInsertionBlocked(editor)) return;
    const pos = position();
    if (pos === null) return;
    const current = editor.state.doc.nodeAt(pos);
    if (!current) return;
    const after = pos + current.nodeSize;
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        tr.insert(after, current.type.create(current.attrs));
        return true;
      })
      .setNodeSelection(after)
      .run();
  };

  const handleClose = (reason: MacroCloseReason) => {
    setConfigOpen(false);
    // 빈 수식은 저장 문법(`$$ … $$`)으로 되돌아오지 못한다 — 아무것도 쓰지 않고 닫으면 블록을 거둔다
    const pos = position();
    const current = pos === null ? null : editor.state.doc.nodeAt(pos);
    if (current && current.attrs.kind === "math" && !String(current.attrs.value).trim()) {
      remove();
      return;
    }
    // ESC·완료는 노드 선택으로 돌아간다(컨플루언스 config panel). 바깥 클릭은 그 자리를 존중한다.
    if (reason !== "outside") window.setTimeout(selectSelf, 0);
  };

  // 미리보기 속 링크는 편집 중 이동하지 않는다 — Link는 defaultPrevented면 내비게이션을 건너뛴다
  const blockLinks = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("a")) event.preventDefault();
  };

  const active = selected || configOpen;
  return (
    <NodeViewWrapper
      className={`macro-block macro-block--${attrs.kind}${active ? " is-selected" : ""}${configOpen ? " is-config-open" : ""}`}
      data-macro-kind={attrs.kind}
      contentEditable={false}
    >
      {/* 이름표 — 컨플루언스처럼 누르면 설정을 연다(마우스 보조 경로라 탭 순서·접근성 트리에서는 뺀다:
          키보드는 블록 선택 후 Enter, 스크린리더는 툴바의 "편집"). */}
      <button
        type="button"
        className="macro-block-label"
        tabIndex={-1}
        aria-hidden="true"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (hasConfig ? setConfigOpen(true) : selectSelf())}
      >
        <Icon size={14} />
        {meta.label}
      </button>
      {active && editable ? (
        <div className="macro-toolbar" role="toolbar" aria-label={`${meta.label} 매크로`}>
          {hasConfig ? (
            <>
              <ToolbarButton label="편집" icon={<Settings2 size={16} aria-hidden />} onClick={() => setConfigOpen(true)} />
              <span className="macro-toolbar-divider" aria-hidden="true" />
            </>
          ) : null}
          {canDuplicate ? (
            <>
              <ToolbarButton label="복제" icon={<Copy size={16} aria-hidden />} onClick={duplicate} />
              <span className="macro-toolbar-divider" aria-hidden="true" />
            </>
          ) : null}
          <ToolbarButton label="삭제" icon={<Trash2 size={16} aria-hidden />} onClick={remove} danger />
        </div>
      ) : null}
      {/* markdown-body — 보기 화면과 같은 목록·표 스타일을 쓴다 */}
      <div className="macro-block-preview markdown-body" onClickCapture={blockLinks}>
        <MacroPreview attrs={attrs} editor={editor} spaceId={spaceId} />
      </div>
      {hasConfig ? (
        <MacroConfigPopover
          open={configOpen}
          attrs={attrs}
          label={meta.label}
          spaceId={spaceId}
          onChange={updateAttrs}
          onClose={handleClose}
          onOpen={() => setConfigOpen(true)}
        />
      ) : null}
    </NodeViewWrapper>
  );
}
