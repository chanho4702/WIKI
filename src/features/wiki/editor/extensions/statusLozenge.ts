import { Node, mergeAttributes } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { STATUS_APPEARANCES, type StatusAppearance } from "../../lib/remarkStatus";
import { StatusLozengeView } from "../components/StatusLozengeView";
import { isMacroInsertionBlocked, requestMacroConfig } from "./macroBlock";

/**
 * 상태 배지 인라인 노드(WIKI-1 A4) — `:status[텍스트]{.appearance}`.
 *
 * 저장 문법은 W23 그대로다(lib/remarkStatus.ts). 예전 편집기는 이걸 텍스트로 들고 있다가
 * `:status\[진행 중\]{.info}`로 이스케이프해 저장했다 — 그 원문은 `escaped`로 기억해 바이트 그대로
 * 되쓰고, 새로 넣거나 고친 배지는 이스케이프 없는 표준 지시자로 쓴다(보기 쪽이 그대로 배지로 읽는다).
 *
 * appearance는 `STATUS_APPEARANCES`(neutral·info·success·warning·danger)만 노드가 된다. 모르는 값
 * (`{.purple}`)과 텍스트가 비었거나 대괄호·역슬래시가 섞인 것은 매칭하지 않고 텍스트로 남긴다 —
 * 원문이 사라지는 게 최악의 실패다.
 */

export const STATUS_LOZENGE_NAME = "statusLozenge";

export interface StatusAttrs {
  text: string;
  appearance: StatusAppearance;
  escaped: boolean;
}

export function isStatusAppearance(value: string): value is StatusAppearance {
  return (STATUS_APPEARANCES as readonly string[]).includes(value);
}

const STATUS_RE = /^:status(?:\[([^[\]\\\n]+)\]|\\\[([^[\]\\\n]+)\\\])\{\.([a-z]+)\}/;

/** 문자열 앞머리의 상태 지시자 → 속성과 길이. 아니면 null. */
export function parseStatusAt(src: string): { attrs: StatusAttrs; length: number } | null {
  const m = STATUS_RE.exec(src);
  if (!m || !isStatusAppearance(m[3])) return null;
  const escaped = m[2] !== undefined;
  return { attrs: { text: escaped ? m[2] : m[1], appearance: m[3], escaped }, length: m[0].length };
}

export function serializeStatus(attrs: StatusAttrs): string {
  const text = attrs.text.replace(/[[\]\\\n]/g, "");
  return attrs.escaped ? `:status\\[${text}\\]{.${attrs.appearance}}` : `:status[${text}]{.${attrs.appearance}}`;
}

/* ── markdown-it 인라인 규칙 (편집 경로) ───────────────────── */

interface MarkdownItInlineState {
  src: string;
  pos: number;
  push: (type: string, tag: string, nesting: number) => { attrs?: [string, string][] };
}

function statusRule(state: MarkdownItInlineState, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x3a /* : */) return false;
  // `::status`는 다른 지시자의 일부다
  if (state.pos > 0 && state.src.charCodeAt(state.pos - 1) === 0x3a) return false;
  const found = parseStatusAt(state.src.slice(state.pos));
  if (!found) return false;
  if (!silent) {
    const token = state.push("wiki_status", "span", 0);
    token.attrs = [
      ["data-text", found.attrs.text],
      ["data-appearance", found.attrs.appearance],
      ["data-escaped", found.attrs.escaped ? "true" : ""],
    ];
  }
  state.pos += found.length;
  return true;
}

const ESCAPE_MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeAttr = (value: string) => value.replace(/[&<>"]/g, (ch) => ESCAPE_MAP[ch]);

const SETUP_FLAG = "__wikiStatusInstalled";
interface MarkdownItLike {
  inline: { ruler: { before: (before: string, name: string, rule: unknown) => void } };
  renderer: { rules: Record<string, unknown> };
}

function setupMarkdownIt(md: MarkdownItLike) {
  const target = md as MarkdownItLike & { [SETUP_FLAG]?: boolean };
  if (target[SETUP_FLAG]) return;
  target[SETUP_FLAG] = true;
  // escape보다 앞 — `\[`가 escape 규칙에 먼저 먹히기 전에 지시자 전체를 본다(`:`에서 시작하므로 충돌 없음)
  md.inline.ruler.before("link", "wiki_status", statusRule);
  md.renderer.rules.wiki_status = (tokens: Array<{ attrs?: [string, string][] }>, idx: number) => {
    const attrs = (tokens[idx].attrs ?? []).map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(" ");
    return `<span data-type="status-lozenge" ${attrs}></span>`;
  };
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    wikiStatusLozenge: {
      /** 커서 위치에 상태 배지를 넣고 선택한다. 기본으로 색·텍스트 팝오버를 연다. */
      insertStatus: (attrs?: Partial<Omit<StatusAttrs, "escaped">>, options?: { openConfig?: boolean }) => ReturnType;
    };
  }
}

export const StatusLozenge = Node.create({
  name: STATUS_LOZENGE_NAME,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      text: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-text") ?? "",
        renderHTML: (attrs) => ({ "data-text": attrs.text }),
      },
      appearance: {
        default: "neutral",
        parseHTML: (el) => {
          const value = el.getAttribute("data-appearance") ?? "neutral";
          return isStatusAppearance(value) ? value : "neutral";
        },
        renderHTML: (attrs) => ({ "data-appearance": attrs.appearance }),
      },
      escaped: {
        default: false,
        parseHTML: (el) => el.getAttribute("data-escaped") === "true",
        renderHTML: (attrs) => (attrs.escaped ? { "data-escaped": "true" } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="status-lozenge"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-type": "status-lozenge" }), node.attrs.text as string];
  },

  renderText({ node }) {
    return node.attrs.text as string;
  },

  // textContent에 배지 텍스트가 잡혀야 한다 — tiptap-markdown 표 직렬화기가 셀의 textContent가 비면
  // 셀 내용을 통째로 건너뛴다(배지만 있는 "상태" 셀이 빈 칸으로 저장되던 원인).
  extendNodeSchema() {
    return { leafText: (node: { attrs: { text?: string } }) => node.attrs.text ?? "" };
  },

  addNodeView() {
    return ReactNodeViewRenderer(StatusLozengeView, { as: "span" });
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: { write: (s: string) => void }, node: { attrs: StatusAttrs }) {
          state.write(serializeStatus(node.attrs));
        },
        parse: { setup: setupMarkdownIt },
      },
    };
  },

  addCommands() {
    return {
      insertStatus:
        (attrs = {}, options = {}) =>
        ({ editor, tr, dispatch }) => {
          if (isMacroInsertionBlocked(editor)) return false;
          const node = editor.schema.nodes[STATUS_LOZENGE_NAME].create({
            text: attrs.text ?? "진행 중",
            appearance: attrs.appearance ?? "info",
            escaped: false,
          });
          if (!dispatch) return true;
          // 바로 앞이 `:`면 한 칸 띄운다 — `상태::status[..]`는 다시 읽을 때 지시자가 아니다
          if (tr.selection.empty && tr.selection.$from.nodeBefore?.text?.endsWith(":")) {
            tr.insertText(" ", tr.selection.from);
          }
          const pos = tr.selection.from;
          tr.replaceSelectionWith(node, false);
          tr.setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView();
          if (options.openConfig ?? true) requestMacroConfig(editor, pos);
          return true;
        },
    };
  },
});
