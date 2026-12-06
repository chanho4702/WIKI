import { Extension, type Editor } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import {
  ChevronRight,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Info,
  CircleCheck,
  StickyNote,
  TriangleAlert,
  OctagonAlert,
  SquareCode,
  Minus,
  ListTree,
  Table,
  Image,
  Paperclip,
  Smile,
  FileInput,
  BadgeCheck,
  Table2,
  Sigma,
  Workflow,
  Tags,
  History,
  Ticket,
} from "lucide-react";
import { WIKI_LINK_OPEN_SOURCE } from "../../lib/wikiLinks";
import { almIssueHref, normalizeAlmIssueKey } from "../../lib/almIssueLink";
import { getPlatformFeatures, peekPlatformFeatures } from "../../store/platformApi";
import { COLUMN_LAYOUT_ICONS } from "../components/ColumnLayoutIcon";
import type { SuggestionIcon } from "../components/SuggestionPopup";
import { openInlinePrompt } from "../components/InlinePromptPopover";
import { SUPPORTED_COLUMN_COUNTS } from "./columns";
import { isMacroInsertionBlocked } from "./macroBlock";
import { loadSlashRecents, recordSlashRecent } from "../../lib/slashRecents";

const slashMenuPluginKey = new PluginKey("slashMenu");
/** 전각 `／`(U+FF0F) 트리거 — 한글 IME에서 "/"가 전각으로 들어가는 경우(05 §1.1) */
const slashMenuFullWidthPluginKey = new PluginKey("slashMenuFullWidth");

/** Mermaid 항목이 넣는 예시 다이어그램 — 빈 코드 블록만 넣으면 문법을 모르는 사용자가 막힌다. */
const MERMAID_SAMPLE = ["graph TD;", "  A[시작] --> B[끝];"].join("\n");

/** 한글 수사 — 레퍼런스 설명문 "N개의 동일한 열 삽입"을 그대로 쓰기 위한 표기. */
const COUNT_WORDS: Record<number, string> = { 1: "한", 2: "두", 3: "세", 4: "네", 5: "다섯" };

export interface SlashItem {
  id: string;
  label: string;
  /** 요소 브라우저(InsertMenu)·슬래시 메뉴 팝업에 라벨 아래 한 줄로 노출하는 설명 */
  description: string;
  /** 팝업·요소 브라우저·단축키 도움말에 함께 표기하는 키 조합(예: "Ctrl+Alt+1").
   *  실제 바인딩은 Tiptap 기본 또는 blockShortcuts.ts — 표기만 하고 여기서 걸지 않는다. */
  shortcut?: string;
  /** 슬래시 메뉴 팝업(SuggestionPopup)에서 라벨 앞에 그리는 아이콘 컴포넌트 —
   * 데이터 객체라 JSX가 아니라 컴포넌트 참조를 저장하고, 렌더는 SuggestionPopup이 담당한다.
   * lucide 아이콘이 기본이고, lucide에 없는 것(열 N개 레이아웃)은 같은 규격의 자체 SVG를 쓴다. */
  icon: SuggestionIcon;
  /**
   * 항목 선택이 일반 편집 명령이 아니라 UI를 열어야 하는 경우의 마커(W6 T4) — 현재는
   * "이모지" 항목만 해당한다. SlashItem.run은 editor만 받으므로 팝오버를 직접 열 수 없다.
   * action이 있으면 호출부(이 파일의 Suggestion command, InsertMenu.tsx의 select)가 run 대신
   * 등록된 오픈 콜백을 호출한다 — run은 그 경우 아무 것도 하지 않는 no-op으로 둔다.
   */
  action?: "openEmoji" | "uploadImage" | "uploadFile";
  /**
   * 다른 제품이 설치돼 있어야 의미가 있는 항목(W3 "ALM 이슈"). 설치 옵션(`products`)을 아직 모르거나
   * 그 제품이 꺼져 있으면 슬래시 메뉴·요소 브라우저에서 숨긴다 — 넣어 봐야 일반 링크로만 보인다.
   */
  requires?: "alm";
  run: (editor: Editor) => void;
}

/**
 * 매크로 블록·상태 배지를 넣는 항목(WIKI-1). 공동 편집 방에 이전 스키마 편집기 참여자가 있으면 그 편집기가
 * 이 노드를 지우므로, 그동안(`isMacroInsertionBlocked`) 슬래시 메뉴·요소 브라우저에서 숨긴다 — 보이는데
 * 골라도 아무 일이 없는 항목을 두지 않는다. 페이지 속성은 상태 배지가 든 표라 같이 숨긴다.
 */
export const MACRO_SLASH_ITEM_IDS: ReadonlySet<string> = new Set([
  "toc",
  "status",
  "properties",
  "propertiesReport",
  "excerptInclude",
  "math",
  "pagesByLabel",
  "recentlyUpdated",
]);

/**
 * 지금 넣을 수 있는 항목인가 — 설치 옵션 조건(필터는 동기라 이미 받아 둔 값(peek)만 본다. 모르면 숨긴다)과,
 * editor를 주면 매크로 삽입 차단 여부까지 본다.
 */
export function isSlashItemAvailable(item: SlashItem, editor?: Editor | null): boolean {
  if (editor && MACRO_SLASH_ITEM_IDS.has(item.id) && isMacroInsertionBlocked(editor)) return false;
  if (!item.requires) return true;
  return peekPlatformFeatures()?.products[item.requires] === true;
}

/** ALM 이슈 키 형식 오류 안내 — 입력 팝오버 필드 아래에 그대로 보인다(예전 alert 문구 유지). */
export const ALM_ISSUE_KEY_ERROR =
  "이슈 키 형식이 아닙니다. 프로젝트 키와 번호를 하이픈으로 이어 입력하세요 (예: PLAT-12).";

/**
 * "ALM 이슈" 키 제출 — 정규화한 키로 `[KEY](/alm/browse/KEY)` 링크를 넣는다(설계 §4.4). 저장은 평범한
 * 마크다운 링크라 ALM이 없는 곳에서도 링크로 남는다. 형식이 틀리면 넣지 않고 오류 문구를 돌려준다.
 */
export function submitAlmIssueKey(editor: Editor, raw: string): string | null {
  const key = normalizeAlmIssueKey(raw);
  if (!key) return ALM_ISSUE_KEY_ERROR;
  editor
    .chain()
    .focus()
    .insertContent({ type: "text", text: key, marks: [{ type: "link", attrs: { href: almIssueHref(key) } }] })
    .unsetMark("link")
    .insertContent(" ")
    .run();
  return null;
}

/** 이미지 URL 제출 — http(s)·상대 경로만 받는다(javascript: 같은 스킴은 넣지 않는다). */
export function submitImageUrl(editor: Editor, raw: string): string | null {
  const src = raw.trim();
  // `/`로 시작하는 내부 경로는 받되 `//host`(프로토콜 상대 외부 주소)는 거부한다(리뷰 M5)
  if (!/^(https?:\/\/|\/(?!\/))/i.test(src)) return "http:// 또는 https:// 주소를 입력하세요.";
  editor.chain().focus().setImage({ src }).run();
  return null;
}

/** "ALM 이슈" — 키를 입력 팝오버로 받는다(WIKI-1 B2, 예전 window.prompt/alert). */
function insertAlmIssueLink(editor: Editor): void {
  openInlinePrompt(editor, {
    label: "ALM 이슈 키",
    placeholder: "예: PLAT-12",
    onSubmit: (value) => submitAlmIssueKey(editor, value),
  });
}

/** "이미지 (URL)" — 주소를 입력 팝오버로 받는다(WIKI-1 B2). TopToolbar의 업로드 폴백도 이 run을 쓴다. */
export function promptImageUrl(editor: Editor): void {
  openInlinePrompt(editor, {
    label: "이미지 URL",
    placeholder: "https://",
    onSubmit: (value) => submitImageUrl(editor, value),
  });
}

/**
 * 노트/팁/경고/주의 패널 삽입 — blockquote로 감싼 뒤 마커 텍스트를 "현재 텍스트블록의 시작
 * 위치"에 삽입한다(W7 T2 — 줄 중간 가드). 이전엔 `insertContent(marker)`로 커서 위치에 바로
 * 삽입했는데, "안내: " 뒤에서 실행하면 "안내: [!NOTE] "처럼 마커가 줄 중간에 박혀
 * remarkAlerts의 `^[!TYPE]` 앵커(줄 시작 고정)에 걸리지 않고 조용히 무늬만 blockquote인
 * 텍스트가 됐다.
 *
 * `.command(({ tr, state }) => ...)`는 체인의 다른 명령들과 같은 트랜잭션(tr)을 공유하므로
 * `state.selection`은 toggleBlockquote가 반영된(매핑된) 이후 상태를 가리킨다 — 즉 여기서 읽는
 * `$from.start()`는 wrap 이후의 블록 시작 위치다. 하나의 트랜잭션으로 처리되므로 실행 취소도
 * 한 번에 묶인다.
 */
function insertAlertMarker(editor: Editor, marker: string): void {
  editor
    .chain()
    .focus()
    .toggleBlockquote()
    .command(({ tr, state }) => {
      tr.insertText(marker, state.selection.$from.start());
      return true;
    })
    .run();
}

/**
 * 열 N개 레이아웃 1~5 — 지원 열 수에서 생성한다.
 * 손으로 5개를 나열하지 않는 이유: `SUPPORTED_COLUMN_COUNTS`와 메뉴가 갈리면
 * "메뉴엔 있는데 만들면 다른 열 수가 나오는" 상태가 된다(예전 2·3열 하드코딩이 그랬다).
 */
const COLUMN_LAYOUT_ITEMS: SlashItem[] = SUPPORTED_COLUMN_COUNTS.map((count) => ({
  id: `columns${count}`,
  label: `열 ${count}개 레이아웃`,
  description: `${COUNT_WORDS[count]}개의 동일한 열 삽입`,
  icon: COLUMN_LAYOUT_ICONS[count],
  run: (e) => e.chain().focus().setColumns(count).run(),
}));

/** 화이트리스트 블록 — 순서가 곧 기본 노출 순서다 */
export const SLASH_ITEMS: SlashItem[] = [
  {
    id: "h1",
    shortcut: "Ctrl+Alt+1",
    label: "제목 1",
    description: "큰 섹션 제목을 추가합니다",
    icon: Heading1,
    run: (e) => e.chain().focus().setHeading({ level: 1 }).run(),
  },
  {
    id: "h2",
    shortcut: "Ctrl+Alt+2",
    label: "제목 2",
    description: "중간 섹션 제목을 추가합니다",
    icon: Heading2,
    run: (e) => e.chain().focus().setHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    shortcut: "Ctrl+Alt+3",
    label: "제목 3",
    description: "작은 섹션 제목을 추가합니다",
    icon: Heading3,
    run: (e) => e.chain().focus().setHeading({ level: 3 }).run(),
  },
  {
    id: "bullet",
    shortcut: "Ctrl+Shift+8",
    label: "글머리 목록",
    description: "글머리 기호로 목록을 만듭니다",
    icon: List,
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    shortcut: "Ctrl+Shift+7",
    label: "번호 목록",
    description: "번호를 매겨 목록을 만듭니다",
    icon: ListOrdered,
    run: (e) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "task",
    shortcut: "Ctrl+Shift+9",
    label: "체크박스 목록",
    description: "체크박스가 있는 할 일 목록을 만듭니다",
    icon: ListChecks,
    run: (e) => e.chain().focus().toggleTaskList().run(),
  },
  {
    id: "quote",
    shortcut: "Ctrl+Shift+B",
    label: "인용",
    description: "인용구 블록을 추가합니다",
    icon: Quote,
    run: (e) => e.chain().focus().toggleBlockquote().run(),
  },
  // GitHub-style alerts — 저장 문법은 순수 blockquote(`> [!TYPE] `)뿐이라 신규 노드 타입이 필요 없다.
  // insertContent("> [!NOTE] ")는 TipTap에서 마크다운으로 재해석되지 않으므로
  // toggleBlockquote()로 blockquote를 먼저 만들고 그 안에 마커 텍스트만 삽입한다.
  //
  // 라벨은 저장 마커가 아니라 **화면 명칭**을 따른다(기획 P7 매핑표 — lib/remarkAlerts.ts).
  // 예전엔 마커 이름을 그대로 써서 화면에 "정보"로 렌더되는 패널을 메뉴에서는 "노트 패널"로
  // 부르고 있었다. IMPORTANT는 렌더만 되고 삽입 경로가 없어 보라 패널을 만들 방법이 없었다.
  {
    id: "note",
    shortcut: "Ctrl+Alt+P",
    label: "정보 패널",
    description: "파란색 정보 패널을 추가합니다",
    icon: Info,
    run: (e) => insertAlertMarker(e, "[!NOTE] "),
  },
  {
    id: "tip",
    label: "성공 패널",
    description: "초록색 성공 패널을 추가합니다",
    icon: CircleCheck,
    run: (e) => insertAlertMarker(e, "[!TIP] "),
  },
  {
    id: "important",
    label: "노트 패널",
    description: "보라색 노트 패널을 추가합니다",
    icon: StickyNote,
    run: (e) => insertAlertMarker(e, "[!IMPORTANT] "),
  },
  {
    id: "warning",
    label: "경고 패널",
    description: "노란색 경고 패널을 추가합니다",
    icon: TriangleAlert,
    run: (e) => insertAlertMarker(e, "[!WARNING] "),
  },
  {
    id: "caution",
    label: "주의 패널",
    description: "빨간색 주의 패널을 추가합니다",
    icon: OctagonAlert,
    run: (e) => insertAlertMarker(e, "[!CAUTION] "),
  },
  {
    id: "toggle",
    shortcut: "Ctrl+Alt+D",
    label: "토글",
    description: "접었다 펼 수 있는 콘텐츠를 추가합니다",
    icon: ChevronRight,
    // 저장은 `:::details[제목]` 확장 문법(extensions/details.ts)
    run: (e) => e.chain().focus().setDetails().run(),
  },
  {
    id: "code",
    shortcut: "Ctrl+Alt+C",
    label: "코드 블록",
    description: "구문 강조가 있는 코드 블록을 추가합니다",
    icon: SquareCode,
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "divider",
    label: "구분선",
    description: "가로 구분선을 추가합니다",
    icon: Minus,
    run: (e) => e.chain().focus().setHorizontalRule().run(),
  },
  {
    id: "table",
    shortcut: "Ctrl+Alt+T",
    label: "표",
    description: "행과 열로 콘텐츠를 구성합니다",
    icon: Table,
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "toc",
    label: "목차",
    description: "문서의 제목으로 목차를 만듭니다",
    icon: ListTree,
    // 저장은 `::toc` 한 줄(remark-directive 리프 지시자, lib/remarkToc.ts). 편집기 안에서는 라이브 목차
    // 블록(extensions/macroBlock.ts)이다 — 설정할 것이 없어 팝오버는 열지 않는다.
    run: (e) => e.chain().focus().insertMacro("toc").run(),
  },
  // 상태 배지·페이지 속성(W23) — 컨플루언스 Status / Page Properties. 저장은 지시자 텍스트(lib/remarkStatus.ts).
  {
    id: "status",
    label: "상태",
    description: "진행 중·완료 같은 상태 배지를 넣습니다",
    icon: BadgeCheck,
    // 상태 배지 노드(extensions/statusLozenge.ts) — 넣자마자 텍스트·색 팝오버가 열린다
    run: (e) => e.chain().focus().insertStatus().run(),
  },
  {
    id: "properties",
    label: "페이지 속성",
    description: "문서 머리에 담당자·상태·기한 같은 속성을 둡니다",
    icon: Table2,
    run: (e) =>
      // 상태 배지가 든 표다 — 이전 스키마 참여자가 있는 공동 편집 방에서는 넣지 않는다(insertStatus와 같은 가드)
      !isMacroInsertionBlocked(e) &&
      e
        .chain()
        .focus()
        // 파이프 텍스트 문단이 아니라 진짜 표를 마커 문단 사이에 넣는다 — 저장은
        // `:::properties` / 빈 줄 / 2열 표 / 빈 줄 / `:::`(왕복 고정점, macroBlock.test.ts)
        .insertContent([
          { type: "paragraph", content: [{ type: "text", text: ":::properties" }] },
          {
            type: "table",
            content: [
              ["항목", "값"],
              ["담당자", null],
              ["상태", { type: "statusLozenge", attrs: { text: "진행 중", appearance: "info" } }],
            ].map(([key, value], row) => ({
              type: "tableRow",
              content: [key, value].map((cell) => ({
                type: row === 0 ? "tableHeader" : "tableCell",
                content: [
                  {
                    type: "paragraph",
                    content: cell === null ? [] : [typeof cell === "string" ? { type: "text", text: cell } : cell],
                  },
                ],
              })),
            })),
          },
          { type: "paragraph", content: [{ type: "text", text: ":::" }] },
        ])
        .run(),
  },
  {
    id: "propertiesReport",
    label: "속성 보고서",
    description: "라벨이 붙은 문서들의 속성을 한눈에 모읍니다",
    icon: Table2,
    run: (e) =>
      e
        .chain()
        .focus()
        .insertMacro("propertiesReport")
        .run(),
  },
  // 발췌(W23) — 컨플루언스 Excerpt / Excerpt Include. 저장은 지시자 텍스트(lib/excerpt.ts),
  // 편집 화면에는 마커가 그대로 보이고 보기 화면에서 렌더된다 — 목차·패널과 같은 방식이다.
  {
    id: "excerpt",
    label: "발췌 블록",
    description: "다른 문서에서 가져다 쓸 부분을 지정합니다",
    icon: Quote,
    run: (e) =>
      e
        .chain()
        .focus()
        .insertContent([
          { type: "paragraph", content: [{ type: "text", text: ":::excerpt" }] },
          { type: "paragraph" },
          { type: "paragraph", content: [{ type: "text", text: ":::" }] },
        ])
        .run(),
  },
  {
    id: "excerptInclude",
    label: "발췌 포함",
    description: "다른 문서의 발췌 블록을 이 자리에 보여줍니다",
    icon: FileInput,
    run: (e) =>
      e
        .chain()
        .focus()
        .insertMacro("excerptInclude")
        .run(),
  },
  // 수식·Mermaid·콘텐츠 매크로(W27-2·W27-3) — 편집 화면에는 마커/코드 블록이 그대로 보이고
  // 보기 화면에서 렌더된다. 목차·발췌와 같은 방식이다.
  {
    id: "math",
    label: "수식",
    description: "LaTeX 수식을 넣습니다",
    icon: Sigma,
    // 저장은 한 줄 `$$ … $$`(보기 쪽 remarkDisplayMath가 블록 수식으로 되돌린다). 편집기 안에서는
    // KaTeX 미리보기 블록이고, 넣자마자 LaTeX 입력 팝오버가 열린다(가짜 예시 수식을 넣지 않는다).
    run: (e) =>
      e
        .chain()
        .focus()
        .insertMacro("math")
        .run(),
  },
  {
    id: "mermaid",
    label: "Mermaid 다이어그램",
    description: "코드로 순서도·시퀀스 다이어그램을 그립니다",
    icon: Workflow,
    run: (e) =>
      e
        .chain()
        .focus()
        .insertContent({
          type: "codeBlock",
          attrs: { language: "mermaid" },
          content: [{ type: "text", text: MERMAID_SAMPLE }],
        })
        .run(),
  },
  {
    id: "pagesByLabel",
    label: "라벨별 문서 목록",
    description: "이 스페이스에서 라벨이 붙은 문서를 모읍니다",
    icon: Tags,
    run: (e) =>
      e
        .chain()
        .focus()
        .insertMacro("pagesByLabel")
        .run(),
  },
  {
    id: "recentlyUpdated",
    label: "최근 업데이트",
    description: "이 스페이스에서 최근 수정된 문서를 보여줍니다",
    icon: History,
    run: (e) =>
      e
        .chain()
        .focus()
        .insertMacro("recentlyUpdated", { limit: 5 })
        .run(),
  },
  {
    id: "almIssue",
    label: "ALM 이슈",
    description: "이슈 키로 상태가 보이는 이슈 링크를 넣습니다",
    icon: Ticket,
    requires: "alm",
    run: insertAlmIssueLink,
  },
  // 열 레이아웃 — 저장 포맷은 `:::` 확장 문법(extensions/columns.ts).
  // 항목명·설명은 레퍼런스(`레이아웃.png`)의 "열 N개 레이아웃 / N개의 동일한 열 삽입"을 그대로 쓴다.
  // 열 수별로 항목을 나누는 것도 레퍼런스와 같다 — 하나의 항목에서 개수를 되묻지 않는다.
  ...COLUMN_LAYOUT_ITEMS,
  {
    id: "imageUpload",
    label: "이미지 업로드",
    description: "파일을 업로드해 이미지를 삽입합니다",
    icon: Image,
    action: "uploadImage",
    run: () => {},
  },
  // 본문 파일 칩(N9) — 저장은 일반 링크 `[파일명](/api/wiki/attachments/{id})`, 편집기·보기가 칩으로 승격한다
  {
    id: "fileUpload",
    label: "파일 첨부",
    description: "파일을 업로드해 본문에 파일 칩을 넣습니다",
    icon: Paperclip,
    action: "uploadFile",
    run: () => {},
  },
  {
    id: "image",
    label: "이미지 (URL)",
    description: "URL로 이미지를 삽입합니다",
    icon: Image,
    run: promptImageUrl,
  },
  {
    id: "emoji",
    label: "이모지",
    description: "이모지를 삽입합니다",
    icon: Smile,
    // run은 no-op — 실제로는 action 마커를 보고 호출부가 EmojiPicker 팝오버를 연다.
    action: "openEmoji",
    run: () => {},
  },
];

/** 그룹 — 빈 검색어일 때 이 순서로 헤더를 달아 나열한다(명세 B1). */
export const SLASH_GROUPS = ["기본 서식", "목록", "패널·강조", "레이아웃", "미디어", "매크로", "연동"] as const;
export type SlashGroup = (typeof SLASH_GROUPS)[number];
/** 빈 검색어 맨 위 "최근 사용" 그룹 헤더 */
export const SLASH_RECENT_GROUP = "최근 사용";

/**
 * 항목별 그룹·검색 별칭(한·영). 항목 정의(SLASH_ITEMS)와 떼어 둔 이유: 항목 객체의 `run` 본문은 매크로
 * 트랙이 따로 고치므로, 메타를 한곳에 모아 서로의 편집이 겹치지 않게 한다. 열 레이아웃은 id 규칙으로 채운다.
 *
 * 별칭에 다른 항목 라벨의 낱말("제목"·"표" 등)을 넣지 않는다 — "/표"가 표 하나만 찾는 계약(slashMenu.test).
 */
const SLASH_META: Record<string, { group: SlashGroup; keywords: string[] }> = {
  h1: { group: "기본 서식", keywords: ["heading", "heading1", "h1", "#", "큰제목"] },
  h2: { group: "기본 서식", keywords: ["heading", "heading2", "h2", "##"] },
  h3: { group: "기본 서식", keywords: ["heading", "heading3", "h3", "###"] },
  quote: { group: "기본 서식", keywords: ["quote", "blockquote", "인용구", ">"] },
  code: { group: "기본 서식", keywords: ["코드", "code", "codeblock", "```", "snippet"] },
  divider: { group: "기본 서식", keywords: ["divider", "hr", "rule", "---", "구분", "선"] },
  table: { group: "기본 서식", keywords: ["table", "grid", "테이블"] },
  bullet: { group: "목록", keywords: ["bullet", "list", "ul", "글머리", "불릿", "-"] },
  ordered: { group: "목록", keywords: ["number", "numbered", "ordered", "list", "ol", "번호", "1."] },
  task: { group: "목록", keywords: ["체크", "todo", "task", "checkbox", "할일", "할 일", "[]"] },
  note: { group: "패널·강조", keywords: ["panel", "info", "note", "정보", "패널", "callout"] },
  tip: { group: "패널·강조", keywords: ["panel", "success", "tip", "성공", "패널", "callout"] },
  important: { group: "패널·강조", keywords: ["panel", "note", "important", "노트", "패널", "callout"] },
  warning: { group: "패널·강조", keywords: ["panel", "warning", "경고", "패널", "callout"] },
  caution: { group: "패널·강조", keywords: ["panel", "error", "caution", "danger", "주의", "위험", "패널", "callout"] },
  status: { group: "패널·강조", keywords: ["상태", "status", "lozenge", "배지", "badge", "라벨색"] },
  toggle: { group: "레이아웃", keywords: ["toggle", "expand", "details", "접기", "펼치기", "토글"] },
  imageUpload: { group: "미디어", keywords: ["image", "upload", "picture", "img", "사진", "그림", "파일"] },
  fileUpload: { group: "미디어", keywords: ["file", "attachment", "upload", "첨부", "파일", "문서", "동영상", "오디오", "video", "audio", "zip", "pdf"] },
  image: { group: "미디어", keywords: ["image", "url", "picture", "img", "사진", "그림", "링크"] },
  emoji: { group: "미디어", keywords: ["emoji", "emoticon", "이모티콘", "smile", ":"] },
  mermaid: { group: "미디어", keywords: ["mermaid", "diagram", "flowchart", "다이어그램", "순서도", "차트"] },
  toc: { group: "매크로", keywords: ["목차", "toc", "contents", "table of contents", "개요"] },
  properties: { group: "매크로", keywords: ["page properties", "properties", "속성", "메타", "metadata"] },
  propertiesReport: { group: "매크로", keywords: ["properties report", "report", "보고서", "속성", "요약"] },
  excerpt: { group: "매크로", keywords: ["excerpt", "발췌", "재사용"] },
  excerptInclude: { group: "매크로", keywords: ["excerpt include", "include", "발췌", "포함", "가져오기"] },
  math: { group: "매크로", keywords: ["math", "latex", "katex", "formula", "equation", "공식", "수학", "$$"] },
  pagesByLabel: { group: "매크로", keywords: ["label", "labels", "content by label", "라벨", "태그", "tag"] },
  recentlyUpdated: { group: "매크로", keywords: ["recent", "recently updated", "최근", "변경", "업데이트"] },
  almIssue: { group: "연동", keywords: ["alm", "issue", "jira", "ticket", "이슈", "티켓"] },
};

export function slashItemGroup(item: SlashItem): SlashGroup {
  if (item.id.startsWith("columns")) return "레이아웃";
  return SLASH_META[item.id]?.group ?? "기본 서식";
}

export function slashItemKeywords(item: SlashItem): string[] {
  if (item.id.startsWith("columns")) return ["column", "columns", "layout", "열", "단", "레이아웃", item.id.slice(7)];
  return SLASH_META[item.id]?.keywords ?? [];
}

/** 공백 무시·소문자 — "속성보고서"로도 "속성 보고서"를 찾는다 */
function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "");
}

const CHOSEONG = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
/** 한글 음절을 초성으로("목차" → "ㅁㅊ"), 그 외 글자는 그대로 */
function toChoseong(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0) - 0xac00;
    out += code >= 0 && code < 11172 ? CHOSEONG[Math.floor(code / 588)] : ch;
  }
  return out;
}
const isChoseongOnly = (q: string) => q.length > 0 && [...q].every((ch) => CHOSEONG.includes(ch));

/**
 * 관련도 점수 — 0이면 불일치. 라벨 접두 > 별칭 일치 > 별칭 접두 > 라벨 포함 > 별칭 포함 > 초성 > 설명.
 * 설명 검색은 요소 브라우저만 한다 — "/"로 빠르게 치는 흐름에서 설명까지 걸리면 엉뚱한 항목이 섞인다.
 */
function scoreItem(item: SlashItem, q: string, withDescription: boolean): number {
  const label = normalize(item.label);
  if (label.startsWith(q)) return 100;
  const keywords = slashItemKeywords(item).map(normalize);
  if (keywords.includes(q)) return 95;
  if (keywords.some((k) => k.startsWith(q))) return 80;
  if (label.includes(q)) return 60;
  if (keywords.some((k) => k.includes(q))) return 40;
  if (isChoseongOnly(q) && toChoseong(label).includes(q)) return 30;
  if (withDescription && normalize(item.description).includes(q)) return 10;
  return 0;
}

/** 최근 사용 가중 — 같은 정도로 맞으면 최근에 쓴 항목을 위로 */
const RECENT_BOOST = 15;

function rankItems(
  query: string,
  withDescription: boolean,
  recents: readonly string[],
  editor?: Editor | null,
): SlashItem[] {
  const q = normalize(query);
  const available = SLASH_ITEMS.filter((item) => isSlashItemAvailable(item, editor));
  if (!q) return available;
  return available
    .map((item, index) => {
      const score = scoreItem(item, q, withDescription);
      return { item, index, score: score && (recents.includes(item.id) ? score + RECENT_BOOST : score) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((r) => r.item);
}

/** 슬래시 메뉴 필터 — 라벨·별칭(한·영)·초성. 검색어가 있으면 관련도 순 평면 목록. */
export function filterSlashItems(query: string, recents: readonly string[] = [], editor?: Editor | null): SlashItem[] {
  return rankItems(query, false, recents, editor);
}

/**
 * InsertMenu(요소 브라우저) 전용 필터 — 슬래시 필터에 설명(description) 부분 일치를 더한다.
 * 마우스로 찾아보는 브라우징 UI라 설명 검색이 오히려 발견성을 높인다.
 */
export function filterInsertMenuItems(query: string, recents: readonly string[] = [], editor?: Editor | null): SlashItem[] {
  return rankItems(query, true, recents, editor);
}

/** 메뉴 한 행 — group은 이 행 위에 헤더를 달 그룹 이름(평면 검색 결과면 없음) */
export interface SlashMenuEntry {
  item: SlashItem;
  group?: string;
}

/**
 * 메뉴에 그릴 행 목록 — 빈 검색어면 "최근 사용"(최대 5) + 그룹 순 나열, 검색어가 있으면 관련도 순 평면.
 * 키보드 순회는 이 배열 위에서 돈다 — 헤더는 행이 아니라서 자연히 건너뛴다.
 */
export function buildSlashMenuEntries(
  query: string,
  {
    recents = [],
    withDescription = false,
    editor = null,
  }: { recents?: readonly string[]; withDescription?: boolean; editor?: Editor | null } = {},
): SlashMenuEntry[] {
  const items = rankItems(query, withDescription, recents, editor);
  if (normalize(query)) return items.map((item) => ({ item }));
  const byId = new Map(items.map((item) => [item.id, item]));
  const recentEntries = recents
    .map((id) => byId.get(id))
    .filter((item): item is SlashItem => item !== undefined)
    .map((item) => ({ item, group: SLASH_RECENT_GROUP }));
  const grouped = SLASH_GROUPS.flatMap((group) =>
    items.filter((item) => slashItemGroup(item) === group).map((item) => ({ item, group: group as string })),
  );
  return [...recentEntries, ...grouped];
}

/**
 * 커서 앞 텍스트 기준으로 "아직 닫히지 않은 [[ 런"이 활성인지 판정 — wikiLinkSuggestion이
 * 반응하는 것과 동일한 패턴이다. `[[운영 /`처럼 [[ 쿼리(공백 허용) 안에 "/"가 오면 두 팝업이
 * 동시에 뜨는 것을 막기 위해 slashMenu의 allow에서 이 함수가 true면 활성화를 거부한다.
 */
export function isInsideOpenWikiLink(textBefore: string): boolean {
  return new RegExp(WIKI_LINK_OPEN_SOURCE).test(textBefore);
}

/** 슬래시 메뉴 팝업 상태 — WikiEditor가 React 상태로 그린다 */
export interface SlashMenuState {
  /** 행 순서 그대로의 항목 — 키보드 순회·클릭 인덱스의 기준 */
  items: SlashItem[];
  /** items[i] 위에 달 그룹 헤더(같은 그룹이 이어지면 첫 행에만 의미가 있다). 평면 검색 결과면 전부 undefined */
  groups: Array<string | undefined>;
  highlight: number;
  clientRect: DOMRect | null;
  /** 클릭 선택(onPick) 시 호출할 선택 커맨드 — onStart/onUpdate마다 최신 것으로 갱신된다 */
  command: (item: SlashItem) => void;
  /** 마우스 이동으로 하이라이트를 옮긴다 — 키보드와 같은 상태를 써야 Enter가 보이는 행을 고른다 */
  setHighlight: (index: number) => void;
}

export interface SlashMenuOptions {
  /** 팝업 상태 브릿지 — null이면 닫힘. 결과 0건이면 items가 빈 상태로 와서 "결과 없음" 행을 그린다. */
  onStateChange: (state: SlashMenuState | null) => void;
  /** action: "openEmoji" 항목이 선택됐을 때 호출 — WikiEditor가 EmojiPicker의 open 상태를 연다 */
  onOpenEmoji: () => void;
  /** action: "uploadImage" 항목이 선택됐을 때 숨은 파일 선택기를 연다 */
  onUploadImage: () => void;
  /** action: "uploadFile" 항목(파일 첨부, N9)이 선택됐을 때 형식 제한 없는 파일 선택기를 연다 */
  onUploadFile: () => void;
}

/** PageUp/PageDown 한 번에 건너뛰는 행 수 */
const PAGE_STEP = 5;

export const SlashMenu = Extension.create<SlashMenuOptions>({
  name: "slashMenu",

  addOptions() {
    return { onStateChange: () => {}, onOpenEmoji: () => {}, onUploadImage: () => {}, onUploadFile: () => {} };
  },

  addProseMirrorPlugins() {
    const { onStateChange, onOpenEmoji, onUploadImage, onUploadFile } = this.options;
    // 설치 옵션을 미리 데운다 — 항목 필터는 동기라 "/"를 누르기 전에 받아 둬야 조건부 항목이 보인다.
    void getPlatformFeatures().catch(() => {});
    let entries: SlashMenuEntry[] = [];
    let highlight = 0;
    let clientRect: (() => DOMRect | null) | null = null;
    let command: ((item: SlashItem) => void) | null = null;
    /** 열려 있는가 — Esc로 닫은 뒤에는 같은 "/"에서 다시 열지 않는다 */
    let open = false;
    /** Esc로 닫은 "/"의 위치 — 같은 트리거가 계속 이어지는 동안 다시 열지 않는다(노션 규칙) */
    let dismissedFrom: number | null = null;
    let currentFrom: number | null = null;
    let lastQuery = "";

    const emit = () =>
      onStateChange(
        open && command
          ? {
              items: entries.map((e) => e.item),
              groups: entries.map((e) => e.group),
              highlight,
              clientRect: clientRect?.() ?? null,
              command,
              setHighlight: (index: number) => {
                if (index === highlight || index < 0 || index >= entries.length) return;
                highlight = index;
                emit();
              },
            }
          : null,
      );

    const close = () => {
      open = false;
      entries = [];
      emit();
    };

    const editor = this.editor;
    // 같은 메뉴 상태를 두 트리거("/"·"／")가 공유한다 — 한 번에 하나만 활성이다
    const buildTrigger = (char: string, pluginKey: PluginKey) =>
      Suggestion({
        editor,
        pluginKey,
        char,
        // "/속성 보고서"처럼 공백이 든 검색어도 받는다. 대신 아래 allow가 닫힘 규칙을 건다.
        allowSpaces: true,
        startOfLine: false,
        // 줄 처음 또는 공백·문장부호 뒤의 "/"만 — "abc/"·URL 안 "/"는 열지 않는다(05 §1.1)
        allowedPrefixes: [" ", ".", "!", "?"],
        allow: ({ editor: activeEditor, state, range, isActive }) => {
          const textBefore = state.doc.textBetween(0, range.from, "\n", "\n");
          if (isInsideOpenWikiLink(textBefore)) return false;
          if (dismissedFrom !== null) {
            if (dismissedFrom === range.from) return false;
            dismissedFrom = null;
          }
          const query = state.doc.textBetween(range.from + 1, range.to, "\n", "\n");
          // "/ " — 슬래시 뒤 바로 공백이면 메뉴가 아니라 글자 "/"를 쓰려는 것이다
          if (/^\s/.test(query)) return false;
          if (buildSlashMenuEntries(query, { editor: activeEditor }).length > 0) return true;
          // 결과 0건: 이미 열려 있던 메뉴가 좁혀진 경우에만 "결과 없음"으로 남긴다. 그 상태에서 공백을
          // 치면 닫는다(노션 규칙). 커서를 옛 "/경로" 텍스트 끝에 놓았다고 빈 메뉴가 튀어나오면 안 된다.
          return isActive === true && !/\s/.test(query);
        },
        command: ({ editor, range, props }) => {
          const item = props as SlashItem;
          // 목록이 그려진 뒤 차단이 켜졌을 수 있다 — 실행할 수 없으면 "/검색어"를 지우거나 최근 사용에
          // 남기지 않고 그대로 둔다(WIKI-1, Codex P2)
          if (!isSlashItemAvailable(item, editor)) return;
          editor.chain().focus().deleteRange(range).run();
          recordSlashRecent(item.id);
          if (item.action === "openEmoji") {
            onOpenEmoji();
            return;
          }
          if (item.action === "uploadImage") {
            onUploadImage();
            return;
          }
          if (item.action === "uploadFile") {
            onUploadFile();
            return;
          }
          item.run(editor);
        },
        items: ({ query, editor: activeEditor }) => {
          entries = buildSlashMenuEntries(query, { recents: loadSlashRecents(), editor: activeEditor });
          return entries.map((e) => e.item);
        },
        render: () => ({
          onStart(props) {
            open = true;
            highlight = 0;
            lastQuery = props.query;
            currentFrom = props.range.from;
            clientRect = props.clientRect ?? null;
            command = props.command as (item: SlashItem) => void;
            emit();
          },
          onUpdate(props) {
            // 검색어가 바뀌면 목록이 다시 정렬되므로 첫 행(가장 관련 높은 항목)으로 돌아간다
            if (props.query !== lastQuery) highlight = 0;
            lastQuery = props.query;
            highlight = Math.min(highlight, Math.max(entries.length - 1, 0));
            currentFrom = props.range.from;
            clientRect = props.clientRect ?? null;
            command = props.command as (item: SlashItem) => void;
            emit();
          },
          onKeyDown(props) {
            if (!open) return false;
            // 한글 IME 조합을 확정하는 Enter가 항목을 고르면 안 된다(05 §1.7 — keyCode 229)
            if (props.event.isComposing || props.event.keyCode === 229) return false;
            const { key } = props.event;
            const count = entries.length;
            if (key === "Escape") {
              dismissedFrom = currentFrom;
              close();
              return true;
            }
            if (count === 0) return false;
            const move = (next: number) => {
              highlight = next;
              emit();
              return true;
            };
            if (key === "ArrowDown") return move((highlight + 1) % count);
            if (key === "ArrowUp") return move((highlight - 1 + count) % count);
            if (key === "Home") return move(0);
            if (key === "End") return move(count - 1);
            if (key === "PageDown") return move(Math.min(highlight + PAGE_STEP, count - 1));
            if (key === "PageUp") return move(Math.max(highlight - PAGE_STEP, 0));
            // Tab/Shift+Tab = ↓/↑(컨플루언스, 05 §1.7) — 메뉴가 떠 있는 동안 Tab이 들여쓰기로 새지 않게 한다
            if (key === "Tab") return move(props.event.shiftKey ? (highlight - 1 + count) % count : (highlight + 1) % count);
            if (key === "Enter" && command) {
              command(entries[highlight].item);
              return true;
            }
            return false;
          },
          onExit() {
            currentFrom = null;
            close();
          },
        }),
      });

    return [buildTrigger("/", slashMenuPluginKey), buildTrigger("／", slashMenuFullWidthPluginKey)];
  },
});
