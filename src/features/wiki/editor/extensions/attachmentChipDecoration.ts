import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { attachmentLinkFromHref, fileKindOf, formatFileSize, type FileKind } from "../../lib/attachmentLink";

/**
 * 본문 파일 칩의 편집기 표현(N9) — 첨부 URL을 가리키는 **링크 마크**를 칩처럼 보이게 데코레이션만 얹는다.
 *
 * 새 노드를 만들지 않는 이유: 저장 포맷이 일반 마크다운 링크 그대로이고(보기 화면과 같은 "링크 승격"),
 * 스키마가 그대로라 공동 편집(Yjs)의 옛 번들 참여자도 이 링크를 지우지 않는다 — `EDITOR_SCHEMA_VERSION`을
 * 올릴 필요가 없다. 화면 전용이라 base.ts가 아니라 WikiEditor에서 붙인다(AlertDecoration과 같은 자리).
 *
 * 아이콘은 보기 화면 칩(lucide File* 아이콘)과 같은 도형을 정적 문자열로 옮긴 것이다(위젯은 React 밖 DOM —
 * alertDecoration.ts와 같은 방식). 크기는 메타(첨부 목록·방금 올린 응답)를 알 때만 뒤에 붙는다.
 */

export interface AttachmentChipMeta {
  filename: string;
  sizeBytes: number;
  contentType: string;
}

export interface AttachmentChipDecorationOptions {
  /** id → 메타. 모르면 링크 글자로 아이콘 종류를 고르고 크기를 생략한다. */
  getMeta: () => ReadonlyMap<string, AttachmentChipMeta>;
}

/** 메타가 새로 왔을 때 데코레이션을 다시 계산시키는 트랜잭션 메타 키. */
export const ATTACHMENT_META_REFRESH = "attachmentChipMeta";

const ICON_SVG: Record<FileKind, string> = {
  document: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  spreadsheet: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/>',
  presentation: '<path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/>',
  archive: '<path d="M13.659 22H18a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v11.5"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M8 12v-1"/><path d="M8 18v-2"/><path d="M8 7V6"/><circle cx="8" cy="20" r="2"/>',
  image: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><circle cx="10" cy="12" r="2"/><path d="m20 17-1.296-1.296a2.41 2.41 0 0 0-3.408 0L9 22"/>',
  video: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M15.033 13.44a.647.647 0 0 1 0 1.12l-4.065 2.352a.645.645 0 0 1-.968-.56v-4.704a.645.645 0 0 1 .967-.56z"/>',
  audio: '<path d="M4 6.835V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2h-.343"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M2 19a2 2 0 0 1 4 0v1a2 2 0 0 1-4 0v-4a6 6 0 0 1 12 0v4a2 2 0 0 1-4 0v-1a2 2 0 0 1 4 0"/>',
  code: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 12.5 8 15l2 2.5"/><path d="m14 12.5 2 2.5-2 2.5"/>',
  file: '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/>',
};

function iconWidget(kind: FileKind): HTMLElement {
  const span = document.createElement("span");
  span.className = "attachment-chip-mark__icon";
  span.contentEditable = "false";
  span.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24", width: "16", height: "16", fill: "none", stroke: "currentColor",
    "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round",
  })) svg.setAttribute(k, v);
  svg.innerHTML = ICON_SVG[kind]; // 정적 상수만 — 사용자 입력이 섞이는 경로 없음
  span.appendChild(svg);
  return span;
}

function sizeWidget(text: string): HTMLElement {
  const span = document.createElement("span");
  span.className = "attachment-chip-mark__size";
  span.contentEditable = "false";
  span.textContent = text;
  return span;
}

interface ChipRange {
  from: number;
  to: number;
  id: string;
  label: string;
}

/** 텍스트 블록 안에서 같은 첨부 링크가 이어진 구간을 하나로 묶는다(굵게 등 다른 마크로 쪼개져도 한 칩). */
function collectRanges(doc: PMNode): ChipRange[] {
  const ranges: ChipRange[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let current: ChipRange | null = null;
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      const href = child.isText
        ? child.marks.find((m) => m.type.name === "link")?.attrs.href as string | undefined
        : undefined;
      const hit = attachmentLinkFromHref(href);
      if (hit && current && current.id === hit.id && current.to === start) {
        current.to = start + child.nodeSize;
        current.label += child.text ?? "";
        return;
      }
      if (current) ranges.push(current);
      current = hit ? { from: start, to: start + child.nodeSize, id: hit.id, label: child.text ?? "" } : null;
    });
    if (current) ranges.push(current);
    return false;
  });
  return ranges;
}

function build(doc: PMNode, meta: ReadonlyMap<string, AttachmentChipMeta>): DecorationSet {
  const decorations: Decoration[] = [];
  for (const range of collectRanges(doc)) {
    const m = meta.get(range.id);
    const kind = fileKindOf(m?.contentType, m?.filename ?? range.label);
    decorations.push(
      Decoration.inline(range.from, range.to, {
        class: "attachment-chip-mark",
        "data-kind": kind,
        "data-attachment-id": range.id,
      }),
      Decoration.widget(range.from, () => iconWidget(kind), {
        side: 1,
        key: `attachment-icon-${range.id}-${kind}`,
        ignoreSelection: true,
      }),
    );
    if (m) {
      const size = formatFileSize(m.sizeBytes);
      decorations.push(Decoration.widget(range.to, () => sizeWidget(size), {
        side: -1,
        key: `attachment-size-${range.id}-${size}`,
        ignoreSelection: true,
      }));
    }
  }
  return DecorationSet.create(doc, decorations);
}

const pluginKey = new PluginKey<DecorationSet>("attachmentChipDecoration");

export const AttachmentChipDecoration = Extension.create<AttachmentChipDecorationOptions>({
  name: "attachmentChipDecoration",

  addOptions() {
    return { getMeta: () => new Map() };
  },

  addProseMirrorPlugins() {
    const { getMeta } = this.options;
    return [
      new Plugin<DecorationSet>({
        key: pluginKey,
        state: {
          init: (_config, state) => build(state.doc, getMeta()),
          apply: (tr, old) =>
            tr.docChanged || tr.getMeta(ATTACHMENT_META_REFRESH) ? build(tr.doc, getMeta()) : old,
        },
        props: {
          decorations: (state) => pluginKey.getState(state),
        },
      }),
    ];
  },
});
