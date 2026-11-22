import { Node, mergeAttributes, type Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { MacroBlockView } from "../components/MacroBlockView";

/**
 * 매크로 블록(WIKI-1 A1) — 리프 지시자 한 줄을 편집기 안의 "살아 있는 블록"으로 승격한다.
 *
 * ## 저장 문법은 하나도 바꾸지 않는다
 *
 * | kind               | 저장 문법(직렬화 결과)            |
 * |--------------------|------------------------------------|
 * | `toc`              | `::toc`                            |
 * | `pagesByLabel`     | `::pages-by-label[라벨]`           |
 * | `recentlyUpdated`  | `::recently-updated{limit=N}` / `::recently-updated` |
 * | `propertiesReport` | `::properties-report[라벨]`        |
 * | `excerptInclude`   | `::excerpt-include[문서 제목]`     |
 * | `math`             | `$$ LaTeX $$` (문단 전체가 그것일 때만) |
 *
 * 예전 편집기는 이 줄들을 텍스트 문단으로 들고 있다가 직렬화기가 대괄호를 `\[`·`\]`로 이스케이프해
 * 저장했다(markdown.test.ts의 `::pages-by-label\[라벨\]` 고정점). 그래서 **원문이 이스케이프형이었는지**를
 * `escaped` 속성으로 기억해 그대로 되쓴다 — 열어서 저장만 한 문서의 본문이 바이트 단위로 같아야 한다.
 * 새로 넣거나 설정을 고친 블록은 이스케이프 없는 표준 지시자로 쓴다(보기 쪽 remark-directive가 바로
 * 읽는 형태 — 이스케이프형은 발췌 포함·속성 보고서를 보기에서 텍스트로 떨어뜨렸다).
 *
 * 수식의 LaTeX는 **원문 그대로**(`raw`) 들고 다닌다. 문단 텍스트로 두면 직렬화기가 `_`·`*`를
 * `\_`·`\*`로 바꿔 수식이 달라졌다 — 보기 쪽 remark-math도 원문을 그대로 KaTeX에 넘기므로 같은 결과다.
 *
 * 형식이 조금이라도 다르면(속성 모양, 대괄호 안 역슬래시, 문단 중간) 매칭하지 않고 문단으로 남긴다 —
 * 모르는 것은 텍스트로 보존한다(유실 금지).
 */

export const MACRO_BLOCK_NAME = "macroBlock";

export const MACRO_KINDS = [
  "toc",
  "pagesByLabel",
  "recentlyUpdated",
  "propertiesReport",
  "excerptInclude",
  "math",
] as const;
export type MacroKind = (typeof MACRO_KINDS)[number];

export interface MacroAttrs {
  kind: MacroKind;
  /** 라벨·문서 제목·LaTeX — kind에 따라 의미가 다르다. toc·recentlyUpdated는 쓰지 않는다. */
  value: string;
  /** recentlyUpdated의 `{limit=N}` — null이면 속성 없이 `::recently-updated`. */
  limit: number | null;
  /** 원문 대괄호가 `\[`·`\]`로 이스케이프돼 있었는가(바이트 보존용). */
  escaped: boolean;
}

/** 대괄호 인자를 받는 지시자 이름 ↔ kind */
const BRACKET_DIRECTIVES: Record<string, MacroKind> = {
  "pages-by-label": "pagesByLabel",
  "properties-report": "propertiesReport",
  "excerpt-include": "excerptInclude",
};
const DIRECTIVE_OF: Partial<Record<MacroKind, string>> = {
  pagesByLabel: "pages-by-label",
  propertiesReport: "properties-report",
  excerptInclude: "excerpt-include",
};

/** 설정 팝오버가 필요한 kind — 슬래시로 넣으면 팝오버가 바로 열린다. */
export function macroNeedsConfig(kind: MacroKind): boolean {
  return kind === "pagesByLabel" || kind === "propertiesReport" || kind === "excerptInclude" || kind === "math";
}

/** 설정할 것이 있는 kind(목차는 없다 — 편집 버튼을 숨긴다). */
export function macroHasConfig(kind: MacroKind): boolean {
  return kind !== "toc";
}

// `\:\:toc`(콜론 이스케이프 저장형)도 목차로 읽되 그 형태를 기억해 되쓴다(escaped)
const TOC_RE = /^(::toc|\\:\\:toc)[ \t]*$/;
// 인자 안에는 대괄호·역슬래시를 허용하지 않는다 — 이스케이프가 섞인 인자는 원문 복원을 장담할 수 없다
const BRACKET_RE = /^::(pages-by-label|properties-report|excerpt-include)(?:\[([^[\]\\\n]*)\]|\\\[([^[\]\\\n]*)\\\])[ \t]*$/;
// 앞자리 0(`{limit=007}`)은 숫자로 되쓰면 바이트가 바뀌므로 매칭하지 않는다(문단으로 보존)
const RECENT_RE = /^::recently-updated(?:\{limit=(0|[1-9]\d{0,2})\})?[ \t]*$/;
const MATH_RE = /^\$\$ (.+) \$\$[ \t]*$/;

/** 한 줄 원문 → 매크로 속성. 매칭되지 않으면 null(문단으로 남긴다). 테스트·붙여넣기 공용. */
export function parseMacroLine(line: string): MacroAttrs | null {
  const toc = TOC_RE.exec(line);
  if (toc) return { kind: "toc", value: "", limit: null, escaped: toc[1] !== "::toc" };
  const bracket = BRACKET_RE.exec(line);
  if (bracket) {
    const escaped = bracket[3] !== undefined;
    return { kind: BRACKET_DIRECTIVES[bracket[1]], value: escaped ? bracket[3] : bracket[2], limit: null, escaped };
  }
  const recent = RECENT_RE.exec(line);
  if (recent) {
    return { kind: "recentlyUpdated", value: "", limit: recent[1] === undefined ? null : Number(recent[1]), escaped: false };
  }
  const math = MATH_RE.exec(line);
  if (math && !math[1].includes("$$")) return { kind: "math", value: math[1], limit: null, escaped: false };
  return null;
}

/** 수식 LaTeX를 저장 형식(한 줄)으로 — 줄바꿈과 그 주변 공백을 공백 하나로. */
export function foldMathLatex(latex: string): string {
  return latex.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** 설정 팝오버가 받지 않는 수식 — 본문에 `$$`가 있으면 저장 문법(`$$ … $$`)이 깨진다. */
export const MATH_DELIMITER_ERROR = "수식 안에는 $$를 쓸 수 없습니다 — 블록 수식의 시작·끝 기호와 겹칩니다";

export function mathLatexError(latex: string): string | null {
  return foldMathLatex(latex).includes("$$") ? MATH_DELIMITER_ERROR : null;
}

/** 매크로 속성 → 저장 문법 한 줄. parseMacroLine의 역함수(원문 고정점). */
export function serializeMacro(attrs: MacroAttrs): string {
  switch (attrs.kind) {
    case "toc":
      return attrs.escaped ? "\\:\\:toc" : "::toc";
    case "recentlyUpdated":
      return attrs.limit === null ? "::recently-updated" : `::recently-updated{limit=${attrs.limit}}`;
    case "math":
      // 저장 문법이 한 줄이다 — 줄바꿈은 공백으로 접는다(LaTeX에서 같은 뜻, 예전 편집기 왕복과 같은 고정점).
      // 본문의 `$$`는 지우지 않는다: 지우면 수식이 바뀐다(유실). 그런 값은 설정 팝오버가 받지 않고
      // (MATH_DELIMITER_ERROR), 파서도 노드로 만들지 않으므로 여기 올 길이 없다 — 와도 문단으로 열화될 뿐 글자는 남는다.
      return `$$ ${foldMathLatex(attrs.value)} $$`;
    default: {
      const name = DIRECTIVE_OF[attrs.kind];
      // 인자에서 문법을 깨는 문자는 뺀다 — 설정 입력이 `]`나 줄바꿈을 받아도 지시자가 깨지지 않게
      const value = attrs.value.replace(/[[\]\\\n]/g, "");
      return attrs.escaped ? `::${name}\\[${value}\\]` : `::${name}[${value}]`;
    }
  }
}

/* ── markdown-it 블록 규칙 (편집 경로) ─────────────────────── */

interface BlockToken {
  attrs?: [string, string][];
  block?: boolean;
  map?: [number, number] | null;
}
type BlockRule = (state: MarkdownItBlockState, startLine: number, endLine: number, silent: boolean) => boolean;
interface MarkdownItBlockState {
  src: string;
  bMarks: number[];
  eMarks: number[];
  tShift: number[];
  sCount: number[];
  blkIndent: number;
  line: number;
  parentType: string;
  isEmpty: (line: number) => boolean;
  push: (type: string, tag: string, nesting: number) => BlockToken;
  md: { block: { ruler: { getRules: (chain: string) => BlockRule[] } } };
}

/**
 * startLine 한 줄짜리 문단이 거기서 끝나는가 — 다음 줄이 비었거나 문단을 끊는 블록이면 그렇다.
 * 다음 줄이 이어지는 문장이면(soft break) 예전처럼 한 문단으로 둬야 직렬화 결과가 바뀌지 않는다.
 */
function paragraphEndsAfter(state: MarkdownItBlockState, startLine: number, endLine: number): boolean {
  const next = startLine + 1;
  if (next >= endLine || state.isEmpty(next)) return true;
  if (state.sCount[next] - state.blkIndent > 3) return false;
  const oldParent = state.parentType;
  state.parentType = "paragraph";
  try {
    return state.md.block.ruler.getRules("paragraph").some((rule) => rule(state, next, endLine, true));
  } finally {
    state.parentType = oldParent;
  }
}

function macroRule(state: MarkdownItBlockState, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  // 목록 항목 안에서는 매칭하지 않는다 — tiptap listItem·taskItem의 content는 `paragraph block*`이라
  // 첫 자식이 매크로면 ProseMirror가 노드를 목록 밖으로 들어 올리고 목록을 쪼갠다(`1. $$ x $$\n2. y`가
  // `1. ` + 수식 + `- y`로 변형 — 리뷰 C1 실측). 항목 둘째 블록도 함께 문단으로 둔다(예전 편집기와 같은 결과).
  if (state.parentType === "list") return false;
  const start = state.bMarks[startLine] + state.tShift[startLine];
  const max = state.eMarks[startLine];
  const attrs = parseMacroLine(state.src.slice(start, max));
  if (!attrs) return false;
  if (!paragraphEndsAfter(state, startLine, endLine)) return false;
  if (silent) return true;

  const token = state.push("wiki_macro", "div", 0);
  token.block = true;
  token.map = [startLine, startLine + 1];
  token.attrs = [
    ["data-kind", attrs.kind],
    ["data-value", attrs.value],
    ["data-limit", attrs.limit === null ? "" : String(attrs.limit)],
    ["data-escaped", attrs.escaped ? "true" : ""],
  ];
  state.line = startLine + 1;
  return true;
}

const ESCAPE_MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeAttr = (value: string) => value.replace(/[&<>"]/g, (ch) => ESCAPE_MAP[ch]);

const SETUP_FLAG = "__wikiMacroBlockInstalled";
interface MarkdownItLike {
  block: { ruler: { before: (beforeName: string, ruleName: string, rule: typeof macroRule, options?: { alt?: string[] }) => void } };
  renderer: { rules: Record<string, unknown> };
}

function setupMarkdownIt(md: MarkdownItLike) {
  const target = md as MarkdownItLike & { [SETUP_FLAG]?: boolean };
  if (target[SETUP_FLAG]) return;
  target[SETUP_FLAG] = true;
  // alt를 비운다 — 문단을 중간에서 끊지 않는다(블록 시작에서만 매칭). 끊으면 "문장\n::toc"의
  // 직렬화가 빈 줄 하나만큼 달라진다.
  md.block.ruler.before("paragraph", "wiki_macro", macroRule, { alt: [] });
  md.renderer.rules.wiki_macro = (tokens: Array<{ attrs?: [string, string][] }>, idx: number) => {
    const attrs = (tokens[idx].attrs ?? []).map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(" ");
    return `<div data-type="macro-block" ${attrs}></div>`;
  };
}

/* ── 설정 팝오버 열기 요청 — 확장 저장소의 작은 pub/sub ─────── */

type OpenListener = (pos: number) => void;
export interface MacroUiStorage {
  /** 마운트 전에 들어온 요청(슬래시 삽입 직후 NodeView가 아직 없다) */
  pendingOpen: number | null;
  listeners: Set<OpenListener>;
  /**
   * 새 매크로·상태 배지 삽입을 막는다 — 공동 편집 방에 이전 스키마 편집기 참여자가 있을 때(WIKI-1).
   * 그 편집기는 이 노드를 모르는 노드로 버린다. 화면(WikiEditor)이 세션 상태를 보고 켠다.
   */
  insertionBlocked: boolean;
  /** 차단 여부가 바뀔 때 다시 그려야 하는 화면(NodeView 툴바의 복제 버튼) */
  blockedListeners: Set<() => void>;
}

/**
 * 에디터별 UI 상태. tiptap v2의 확장 storage(`addStorage`)는 확장 인스턴스에 한 번 만들어져 **같은 확장을 쓰는
 * 모든 에디터가 공유**한다(헤드리스 변환기·다시 마운트된 편집기 포함) — 거기에 두면 한 편집기의 삽입 차단·열기
 * 요청이 다른 편집기로 샌다(테스트에서 실측). 그래서 에디터를 키로 하는 WeakMap에 둔다.
 */
const uiStates = new WeakMap<Editor, MacroUiStorage>();

function uiStorage(editor: Editor): MacroUiStorage {
  let state = uiStates.get(editor);
  if (!state) {
    state = { pendingOpen: null, listeners: new Set(), insertionBlocked: false, blockedListeners: new Set() };
    uiStates.set(editor, state);
  }
  return state;
}

/** pos의 매크로/상태 노드에 "설정을 열어라"를 알린다. 이미 마운트된 NodeView는 즉시, 아니면 마운트 때 받는다. */
export function requestMacroConfig(editor: Editor, pos: number): void {
  const storage = uiStorage(editor);
  if (!storage) return;
  storage.pendingOpen = pos;
  storage.listeners.forEach((listener) => listener(pos));
}

/** NodeView가 구독한다 — 자기 위치의 요청이면 소비하고 true. */
export function subscribeMacroConfig(editor: Editor, listener: OpenListener): () => void {
  const storage = uiStorage(editor);
  if (!storage) return () => {};
  storage.listeners.add(listener);
  return () => storage.listeners.delete(listener);
}

export function consumePendingMacroConfig(editor: Editor, pos: number): boolean {
  const storage = uiStorage(editor);
  if (!storage || storage.pendingOpen !== pos) return false;
  storage.pendingOpen = null;
  return true;
}

/**
 * 팝오버를 "에디터 포커스가 자리 잡은 뒤" 연다. tiptap의 focus 명령은 다음 프레임에 view.focus()를
 * 하므로, 그 전에 열면 팝오버 입력으로 간 포커스를 에디터가 되가져가 Radix가 "바깥 포커스"로 닫는다
 * (슬래시 삽입 경로가 `.focus()` 체인이다).
 */
export function afterEditorFocusSettles(fn: () => void): () => void {
  let timer = 0;
  const frame = requestAnimationFrame(() => {
    timer = window.setTimeout(fn, 0);
  });
  return () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
}

/** 새 매크로·상태 배지 삽입이 막혀 있는가(이전 스키마 참여자). */
export function isMacroInsertionBlocked(editor: Editor): boolean {
  return uiStorage(editor).insertionBlocked;
}

export function setMacroInsertionBlocked(editor: Editor, blocked: boolean): void {
  const storage = uiStorage(editor);
  if (storage.insertionBlocked === blocked) return;
  storage.insertionBlocked = blocked;
  storage.blockedListeners.forEach((listener) => listener());
}

/** useSyncExternalStore용 구독 — 차단 여부가 바뀌면 알린다. */
export function subscribeMacroInsertionBlocked(editor: Editor, listener: () => void): () => void {
  const storage = uiStorage(editor);
  storage.blockedListeners.add(listener);
  return () => storage.blockedListeners.delete(listener);
}

export function clearPendingMacroConfig(editor: Editor): void {
  const storage = uiStorage(editor);
  if (storage) storage.pendingOpen = null;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    wikiMacroBlock: {
      /** 현재 위치에 매크로 블록을 넣고 선택한다. 설정이 필요한 kind는 설정 팝오버를 연다. */
      insertMacro: (kind: MacroKind, attrs?: Partial<Omit<MacroAttrs, "kind">>, options?: { openConfig?: boolean }) => ReturnType;
      /** 선택된(NodeSelection) 매크로·상태 노드의 설정을 연다. */
      openMacroConfig: () => ReturnType;
    };
  }
}

export const MacroBlock = Node.create({
  name: MACRO_BLOCK_NAME,
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addStorage() {
    return {
      markdown: {
        serialize(
          state: { write: (s: string) => void; closeBlock: (n: unknown) => void },
          node: { attrs: MacroAttrs },
        ) {
          state.write(serializeMacro(node.attrs));
          state.closeBlock(node);
        },
        parse: { setup: setupMarkdownIt },
      },
    };
  },

  addAttributes() {
    return {
      kind: {
        default: "toc",
        parseHTML: (el) => {
          const kind = el.getAttribute("data-kind") ?? "toc";
          return (MACRO_KINDS as readonly string[]).includes(kind) ? kind : "toc";
        },
        renderHTML: (attrs) => ({ "data-kind": attrs.kind }),
      },
      value: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-value") ?? "",
        renderHTML: (attrs) => ({ "data-value": attrs.value }),
      },
      limit: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute("data-limit");
          return raw ? Number(raw) : null;
        },
        renderHTML: (attrs) => (attrs.limit === null ? {} : { "data-limit": String(attrs.limit) }),
      },
      escaped: {
        default: false,
        parseHTML: (el) => el.getAttribute("data-escaped") === "true",
        renderHTML: (attrs) => (attrs.escaped ? { "data-escaped": "true" } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="macro-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "macro-block" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MacroBlockView);
  },

  addCommands() {
    return {
      insertMacro:
        (kind, attrs = {}, options = {}) =>
        ({ editor, tr, dispatch }) => {
          if (isMacroInsertionBlocked(editor)) return false;
          const node = editor.schema.nodes[MACRO_BLOCK_NAME].create({
            kind,
            value: attrs.value ?? "",
            limit: attrs.limit ?? null,
            escaped: false,
          });
          if (!dispatch) return true;
          const { $from } = tr.selection;
          // 빈 문단(슬래시를 지운 자리)이면 그 문단을 매크로로 바꾸고, 아니면 현재 블록 뒤에 넣는다
          const parent = $from.parent;
          let pos: number;
          const container = $from.depth > 0 ? $from.node(-1) : null;
          const index = $from.depth > 0 ? $from.index(-1) : 0;
          if (
            parent.type.name === "paragraph" &&
            parent.content.size === 0 &&
            container?.canReplaceWith(index, index + 1, node.type)
          ) {
            pos = $from.before();
            tr.replaceWith(pos, $from.after(), node);
          } else {
            pos = $from.depth > 0 ? $from.after() : $from.pos;
            tr.insert(pos, node);
          }
          tr.setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView();
          if (options.openConfig ?? macroNeedsConfig(kind)) requestMacroConfig(editor, pos);
          return true;
        },
      openMacroConfig:
        () =>
        ({ editor, state }) => {
          const sel = state.selection;
          if (!(sel instanceof NodeSelection)) return false;
          const name = sel.node.type.name;
          if (name === MACRO_BLOCK_NAME && !macroHasConfig(sel.node.attrs.kind as MacroKind)) return false;
          if (name !== MACRO_BLOCK_NAME && name !== "statusLozenge") return false;
          requestMacroConfig(editor, sel.from);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      // 노드 선택 상태에서 Enter = 설정 열기(컨플루언스 extension 선택 동작). 그 밖엔 기본 Enter.
      Enter: ({ editor }) => editor.commands.openMacroConfig(),
    };
  },
});
