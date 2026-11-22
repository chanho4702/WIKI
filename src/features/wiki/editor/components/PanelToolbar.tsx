import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { liftTarget } from "@tiptap/pm/transform";
import { Tooltip } from "@chanho/react";
import { CircleCheck, Info, OctagonAlert, RemoveFormatting, StickyNote, TriangleAlert, type LucideIcon } from "lucide-react";
import { ALERT_TYPES } from "../extensions/alertDecoration";

/**
 * 패널 플로팅 툴바(WIKI-1 A5) — 커서가 패널(`> [!NOTE] …`) 안에 있으면 패널 바로 위에 붙는다
 * (컨플루언스 panel floating toolbar). 종류 5개 전환 + 패널 해제.
 *
 * 저장 문법은 그대로다: 전환은 첫 줄 마커 텍스트(`[!NOTE]`)만 바꾸고, 해제는 마커를 지우고
 * 인용 블록을 벗겨 일반 문단으로 돌린다. 마커 숨김·아이콘은 계속 alertDecoration이 그린다.
 */

const ICONS: Record<string, LucideIcon> = {
  note: Info,
  tip: CircleCheck,
  important: StickyNote,
  warning: TriangleAlert,
  caution: OctagonAlert,
};

const MARKER_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\] ?/;

interface ActivePanel {
  pos: number;
  node: ProseMirrorNode;
  marker: string;
  /** 마커(뒤 공백 포함) 길이 */
  markerLen: number;
  rect: DOMRect;
}

/** 선택이 들어 있는 가장 가까운 패널 blockquote. */
export function findActivePanel(editor: Editor): Omit<ActivePanel, "rect"> | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name !== "blockquote") continue;
    const text = node.firstChild?.type.name === "paragraph" ? node.firstChild.firstChild : null;
    const match = text?.isText ? MARKER_RE.exec(text.text ?? "") : null;
    if (!match) return null;
    return { pos: $from.before(depth), node, marker: match[1], markerLen: match[0].length };
  }
  return null;
}

export function PanelToolbar({ editor }: { editor: Editor }) {
  const [panel, setPanel] = useState<ActivePanel | null>(null);

  useEffect(() => {
    const update = () => {
      const found = editor.isEditable ? findActivePanel(editor) : null;
      const dom = found ? editor.view.nodeDOM(found.pos) : null;
      setPanel(found && dom instanceof HTMLElement ? { ...found, rect: dom.getBoundingClientRect() } : null);
    };
    update();
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);

  if (!panel) return null;

  const switchTo = (marker: string) => {
    if (marker === panel.marker) return;
    const from = panel.pos + 2; // blockquote(+1) → paragraph(+1)
    const oldMarker = `[!${panel.marker}]`;
    editor.view.dispatch(editor.state.tr.insertText(`[!${marker}]`, from, from + oldMarker.length));
  };

  const unwrap = () => {
    const from = panel.pos + 2;
    const tr = editor.state.tr.delete(from, from + panel.markerLen);
    const bq = tr.doc.nodeAt(panel.pos);
    if (bq) {
      const range = tr.doc.resolve(panel.pos + 1).blockRange(tr.doc.resolve(panel.pos + bq.nodeSize - 1));
      const target = range ? liftTarget(range) : null;
      if (range && target !== null) tr.lift(range, target);
    }
    editor.view.dispatch(tr);
    editor.view.focus();
  };

  // 패널 위에 붙인다 — 위 공간이 모자라면(스크롤로 상단이 가려짐) 화면 안쪽으로 내린다(TableToolbar와 같은 규칙)
  const top = Math.max(panel.rect.top - 44, 60);
  const left = Math.max(panel.rect.left, 8);
  return (
    <div className="panel-toolbar" role="toolbar" aria-label="패널 편집" style={{ top, left }}>
      {ALERT_TYPES.map((entry) => {
        const Icon = ICONS[entry.type];
        const pressed = entry.marker === panel.marker;
        return (
          <Tooltip key={entry.type} content={`${entry.label} 패널`} side="top">
            <button
              type="button"
              className={`panel-toolbar-btn panel-toolbar-btn--${entry.type}`}
              aria-label={`${entry.label} 패널로 전환`}
              aria-pressed={pressed}
              onMouseDown={(e) => {
                e.preventDefault();
                switchTo(entry.marker);
              }}
            >
              <Icon size={16} aria-hidden />
            </button>
          </Tooltip>
        );
      })}
      <span className="panel-toolbar-divider" aria-hidden="true" />
      <Tooltip content="패널 해제" side="top">
        <button
          type="button"
          className="panel-toolbar-btn"
          aria-label="패널 해제"
          onMouseDown={(e) => {
            e.preventDefault();
            unwrap();
          }}
        >
          <RemoveFormatting size={16} aria-hidden />
        </button>
      </Tooltip>
    </div>
  );
}
