import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Lozenge, Popover, TextField, Tooltip } from "@chanho/react";
import { Check } from "lucide-react";
import { STATUS_APPEARANCES, type StatusAppearance } from "../../lib/remarkStatus";
import { afterEditorFocusSettles, consumePendingMacroConfig, subscribeMacroConfig } from "../extensions/macroBlock";
import { useEditorEditable } from "../editableContext";
import type { StatusAttrs } from "../extensions/statusLozenge";

/**
 * 상태 배지 NodeView(WIKI-1 A4) — 보기 화면과 같은 DS Lozenge로 그린다.
 * 누르거나(또는 선택 후 Enter) 슬래시로 넣으면 팝오버: 텍스트 + 색 5개 + 자주 쓰는 프리셋.
 * Enter·ESC·바깥 클릭 모두 확정이다(ESC도 취소가 아니다 — 컨플루언스 상태 피커, 05 §3). 빈 텍스트로
 * 확정하면 배지를 지운다. 색은 저장 문법이 받는 5개(appearance)만 둔다.
 */

export const STATUS_COLOR_NAMES: Record<StatusAppearance, string> = {
  neutral: "회색",
  info: "파랑",
  success: "초록",
  warning: "노랑",
  danger: "빨강",
};

export const STATUS_PRESETS: Array<{ text: string; appearance: StatusAppearance }> = [
  { text: "진행 중", appearance: "info" },
  { text: "완료", appearance: "success" },
  { text: "검토 중", appearance: "warning" },
  { text: "보류", appearance: "neutral" },
  { text: "위험", appearance: "danger" },
];

/** 추천 칩 상한 — 컨플루언스 상태 피커와 같다(05 §3 MAX_SUGGESTED_STATUSES). */
export const MAX_SUGGESTED_STATUSES = 20;

type StatusChoice = { text: string; appearance: StatusAppearance };

/**
 * 추천 칩 — 이 문서에 이미 쓰인 상태를 가까운 것부터(텍스트+색 중복 제거) 먼저, 그다음 기본 프리셋.
 * 한 문서 안에서 같은 상태 이름을 같은 색으로 맞춰 쓰게 돕는다(컨플루언스 getSuggestedStatuses).
 */
export function suggestStatuses(doc: ProseMirrorNode, selfPos: number | null): StatusChoice[] {
  const used: Array<StatusChoice & { distance: number }> = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "statusLozenge" || pos === selfPos) return;
    const text = String(node.attrs.text ?? "").trim();
    if (text) used.push({ text, appearance: node.attrs.appearance as StatusAppearance, distance: Math.abs(pos - (selfPos ?? 0)) });
  });
  used.sort((a, b) => a.distance - b.distance);
  const seen = new Set<string>();
  const out: StatusChoice[] = [];
  for (const choice of [...used, ...STATUS_PRESETS]) {
    const key = `${choice.appearance}|${choice.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ text: choice.text, appearance: choice.appearance });
    if (out.length >= MAX_SUGGESTED_STATUSES) break;
  }
  return out;
}

export function StatusLozengeView({ node, editor, getPos, selected }: NodeViewProps) {
  const editable = useEditorEditable(editor);
  const attrs = node.attrs as StatusAttrs;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(attrs.text);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const restoreRef = useRef(false);

  // getPos는 NodeView가 갱신될 때마다 새 함수로 온다 — 구독 effect가 그때마다 다시 돌면 예약해 둔
  // "설정 열기"가 취소된다(실브라우저에서 슬래시 삽입 직후 선택·포커스 갱신이 그랬다). ref로 최신값만 읽는다.
  const getPosRef = useRef(getPos);
  getPosRef.current = getPos;
  const position = useCallback((): number | null => {
    const current = getPosRef.current;
    const pos = typeof current === "function" ? current() : undefined;
    return typeof pos === "number" ? pos : null;
  }, []);

  useEffect(() => {
    if (!editable) return;
    // 요청은 실제로 열 때 소비한다(MacroBlockView와 같은 이유 — 재마운트가 요청을 이어받게)
    let cancelOpen: (() => void) | null = null;
    const schedule = () => {
      cancelOpen?.();
      cancelOpen = afterEditorFocusSettles(() => {
        const pos = position();
        if (pos !== null && consumePendingMacroConfig(editor, pos)) setOpen(true);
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
  }, [editor, position, editable]);

  // 열릴 때마다 현재 노드 텍스트에서 시작하고 전체 선택한다(바로 덮어쓰기)
  useEffect(() => {
    if (!open) return;
    setText(attrs.text);
    const id = window.setTimeout(() => inputRef.current?.select(), 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 열림 전이에서만
  }, [open]);

  const apply = (patch: Partial<Omit<StatusAttrs, "escaped">>) => {
    const pos = position();
    if (pos === null) return;
    const current = editor.state.doc.nodeAt(pos);
    if (!current || current.type.name !== node.type.name) return;
    let tr = editor.state.tr;
    let changed = false;
    for (const [key, value] of Object.entries({ ...patch, escaped: false })) {
      if (current.attrs[key] === value) continue;
      tr = tr.setNodeAttribute(pos, key, value);
      changed = true;
    }
    if (changed) editor.view.dispatch(tr);
  };

  const commit = (restore: boolean, override?: string) => {
    setOpen(false);
    const pos = position();
    if (pos === null) return;
    const value = (override ?? text).trim();
    const current = editor.state.doc.nodeAt(pos);
    if (!current) return;
    if (!value) {
      editor.chain().focus().deleteRange({ from: pos, to: pos + current.nodeSize }).run();
      return;
    }
    apply({ text: value });
    if (restore) window.setTimeout(() => editor.chain().setNodeSelection(pos).focus().run(), 0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // 한글 조합을 확정하는 Enter는 배지 확정이 아니다(리뷰 M4 — 슬래시 메뉴와 같은 가드)
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      commit(true);
    }
    if (event.key === "Escape") restoreRef.current = true;
  };

  return (
    <NodeViewWrapper as="span" className={`status-lozenge-view${selected || open ? " is-selected" : ""}`}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) {
            if (editable) setOpen(true);
            return;
          }
          const restore = restoreRef.current;
          restoreRef.current = false;
          commit(restore);
        }}
        side="bottom"
        align="start"
        label="상태 편집"
        className="status-config"
        initialFocusRef={inputRef}
        trigger={
          <span className="status-lozenge-trigger" data-appearance={attrs.appearance}>
            <Lozenge appearance={attrs.appearance} className="md-status">
              {attrs.text}
            </Lozenge>
          </span>
        }
      >
        {open ? (
          <div className="status-config-body" onKeyDown={onKeyDown}>
            <TextField
              ref={inputRef}
              label="상태 텍스트"
              size="compact"
              value={text}
              maxLength={40}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="status-config-swatches" role="group" aria-label="색">
              {STATUS_APPEARANCES.map((appearance) => (
                <Tooltip key={appearance} content={STATUS_COLOR_NAMES[appearance]} side="bottom">
                  <button
                    type="button"
                    className="status-swatch"
                    data-appearance={appearance}
                    aria-label={STATUS_COLOR_NAMES[appearance]}
                    aria-pressed={attrs.appearance === appearance}
                    onClick={() => apply({ appearance })}
                  >
                    {attrs.appearance === appearance ? <Check size={12} aria-hidden /> : null}
                  </button>
                </Tooltip>
              ))}
            </div>
            <div className="status-config-presets" role="group" aria-label="추천 상태">
              {suggestStatuses(editor.state.doc, position()).map((preset) => (
                <button
                  key={`${preset.appearance}-${preset.text}`}
                  type="button"
                  className="status-preset"
                  onClick={() => {
                    setText(preset.text);
                    apply({ text: preset.text, appearance: preset.appearance });
                    commit(true, preset.text);
                  }}
                >
                  <Lozenge appearance={preset.appearance}>{preset.text}</Lozenge>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </Popover>
    </NodeViewWrapper>
  );
}
