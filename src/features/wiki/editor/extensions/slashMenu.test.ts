import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALM_ISSUE_KEY_ERROR,
  SLASH_ITEMS,
  SlashMenu,
  buildSlashMenuEntries,
  filterInsertMenuItems,
  filterSlashItems,
  isInsideOpenWikiLink,
  submitAlmIssueKey,
} from "./slashMenu";
import { registerInlinePromptHost, type InlinePromptRequest } from "../components/InlinePromptPopover";
import type { SlashItem, SlashMenuState } from "./slashMenu";
import { loadSlashRecents } from "../../lib/slashRecents";
import { parseMarkdown, serializeMarkdown } from "../markdown";
import { Editor } from "@tiptap/core";
import { buildBaseExtensions } from "./base";
import { SUPPORTED_COLUMN_COUNTS } from "./columns";
import { MOCK_FEATURES_KEY, __resetPlatformFeaturesForTest, getPlatformFeatures } from "../../store/platformApi";

describe("슬래시 메뉴", () => {
  it("전체 항목 — 화이트리스트 블록과 일치", () => {
    // 열 레이아웃은 1~5 (레퍼런스 `레이아웃.png`) — 예전엔 2·3열뿐이었다
    expect(SLASH_ITEMS.map((i) => i.id)).toEqual([
      "h1", "h2", "h3", "bullet", "ordered", "task", "quote",
      // important(보라 노트 패널)는 렌더만 되고 삽입 경로가 없었다 — 기획 P7로 노출
      "note", "tip", "important", "warning", "caution",
      "toggle", "code", "divider", "table", "toc",
      "status", "properties", "propertiesReport", "excerpt", "excerptInclude",
      // 수식·Mermaid·콘텐츠 매크로(W27-2·W27-3)
      "math", "mermaid", "pagesByLabel", "recentlyUpdated",
      // 위키↔ALM 스마트 링크(W3) — 설치 옵션 products.alm일 때만 필터를 통과한다(아래 describe)
      "almIssue",
      "columns1", "columns2", "columns3", "columns4", "columns5",
      // 본문 파일 칩(N9) — 이미지가 아닌 파일 업로드
      "imageUpload", "fileUpload", "image", "emoji",
    ]);
  });

  it("열 레이아웃 항목의 라벨·설명이 레퍼런스와 같다", () => {
    const item = SLASH_ITEMS.find((i) => i.id === "columns4")!;
    expect(item.label).toBe("열 4개 레이아웃");
    expect(item.description).toBe("네개의 동일한 열 삽입");
  });

  it.each(SUPPORTED_COLUMN_COUNTS)("열 %i개 항목이 실제로 그만큼 열을 만든다", (count) => {
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("") });
    SLASH_ITEMS.find((i) => i.id === `columns${count}`)!.run(editor);
    const md = serializeMarkdown(editor.getJSON());
    expect(md).toContain("::::columns");
    // 메뉴 항목 수와 실제 생성 열 수가 갈리면 "메뉴엔 있는데 다른 게 나오는" 상태가 된다
    expect(md.match(/:::column$/gm)).toHaveLength(count);
    editor.destroy();
  });

  it("한글 라벨 필터", () => {
    expect(filterSlashItems("제목").map((i) => i.id)).toEqual(["h1", "h2", "h3"]);
    expect(filterSlashItems("표").map((i) => i.id)).toEqual(["table"]);
  });

  it("전 항목이 비어 있지 않은 설명을 갖는다 — 요소 브라우저(InsertMenu)에 노출", () => {
    for (const item of SLASH_ITEMS) {
      expect(item.description.length).toBeGreaterThan(0);
    }
  });

  it("run(h1)은 현재 블록을 제목1로 바꾼다", () => {
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    SLASH_ITEMS.find((i) => i.id === "h1")!.run(editor);
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("# 본문");
    editor.destroy();
  });

  // W6 T4 — "이모지" 항목은 run(editor)에서 직접 삽입하지 않는다(SlashItem.run은 editor만 받아
  // UI(EmojiPicker 팝오버)를 열 수 없기 때문). action 마커로 구분하고 run은 문서를 바꾸지 않는
  // no-op이어야 한다 — 실제 열기는 호출부(Suggestion command/InsertMenu.select)가 담당한다.
  it("emoji 항목은 action: openEmoji 마커를 갖고, run(editor)은 문서를 바꾸지 않는 no-op이다", () => {
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    const item = SLASH_ITEMS.find((i) => i.id === "emoji")!;
    expect(item.action).toBe("openEmoji");
    item.run(editor);
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("본문");
    editor.destroy();
  });

  // GitHub-style alerts — 저장 문법은 순수 blockquote + [!TYPE] 마커 텍스트뿐이다(신규 노드 타입 없음).
  // tiptap-markdown 직렬화기는 "["를 링크 문법과의 혼동을 막기 위해 "\["로 이스케이프한다 —
  // 저장 문자열에는 백슬래시가 남지만, remark-parse(react-markdown 렌더 경로)는 이를 파싱 시점에
  // 다시 리터럴 "["로 되돌리므로 remarkAlerts 마커 인식에는 영향이 없다 —
  // MarkdownView.test.tsx의 "이스케이프 저장형(\[!NOTE\])도 md-alert-note 패널로 렌더한다" 및
  // "비이스케이프 입력이 에디터 왕복(파싱→직렬화) 후에도 패널로 유지된다" 테스트로 실증했다.
  describe.each([
    { id: "note", marker: "[!NOTE]" },
    { id: "tip", marker: "[!TIP]" },
    { id: "warning", marker: "[!WARNING]" },
    { id: "caution", marker: "[!CAUTION]" },
  ])("run($id)은 blockquote + $marker 마커를 삽입한다", ({ id, marker }) => {
    it("직렬화하면 (이스케이프된) blockquote 마크다운이 된다", () => {
      const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("") });
      SLASH_ITEMS.find((i) => i.id === id)!.run(editor);
      const md = serializeMarkdown(editor.getJSON()).trim();
      const escapedMarker = marker.replace(/\[/g, "\\[").replace(/\]/g, "\\]");
      expect(md).toBe(`> ${escapedMarker}`);
      editor.destroy();
    });

    // 회귀(W7 T2 — 줄 중간 가드): 커서가 블록 시작이 아니라 중간(여기서는 줄 끝)에 있으면
    // 이전엔 insertContent가 커서 위치에 그대로 마커를 박아 "안내:[!NOTE] "처럼 마커가 줄 중간에
    // 오고, remarkAlerts의 `^[!TYPE]`(줄 시작 앵커)에 걸리지 않아 조용히 무늬만 blockquote인
    // 텍스트가 됐다. 이제는 항상 현재 텍스트블록의 시작 위치에 마커를 삽입한다.
    it("커서가 블록 중간(줄 끝)에 있어도 마커는 블록 시작에 삽입된다", () => {
      const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("안내:") });
      editor.commands.setTextSelection(editor.state.doc.content.size);
      SLASH_ITEMS.find((i) => i.id === id)!.run(editor);
      const md = serializeMarkdown(editor.getJSON()).trim();
      const escapedMarker = marker.replace(/\[/g, "\\[").replace(/\]/g, "\\]");
      expect(md).toBe(`> ${escapedMarker} 안내:`);
      editor.destroy();
    });
  });

  // 회귀: 리뷰어 Important — [[ 쿼리(공백 허용) 안에 "/"가 오면 wikiLinkSuggestion과
  // slashMenu가 동시에 활성화돼 팝업이 겹쳤다. slashMenu의 allow는 이 함수로 활성화를 거부한다.
  describe("isInsideOpenWikiLink — [[ 쿼리 안에서는 슬래시 메뉴를 막는다", () => {
    it("열린 [[ 런 안(공백 포함)이면 true", () => {
      expect(isInsideOpenWikiLink("[[운영 ")).toBe(true);
      expect(isInsideOpenWikiLink("메모: [[운영 가이드")).toBe(true);
    });

    it("[[가 ]]로 닫혔으면 false", () => {
      expect(isInsideOpenWikiLink("[[운영]] ")).toBe(false);
    });

    it("[[가 아예 없으면 false", () => {
      expect(isInsideOpenWikiLink("일반 텍스트")).toBe(false);
    });

    it("개행을 건너 [[가 있었다면(다른 줄) false", () => {
      expect(isInsideOpenWikiLink("[[운영\n")).toBe(false);
    });
  });

  describe("filterInsertMenuItems — InsertMenu 전용 필터(라벨+설명)", () => {
    it("라벨 부분 일치는 filterSlashItems와 동일하게 동작한다", () => {
      expect(filterInsertMenuItems("표").map((i) => i.id)).toEqual(["table"]);
    });

    it("설명(description) 부분 일치로도 항목을 찾는다 — filterSlashItems(라벨 전용)는 못 찾는다", () => {
      // "구분선" 항목의 설명은 "가로 구분선을 추가합니다" — "가로"는 라벨엔 없고 설명에만 있다.
      expect(filterSlashItems("가로").map((i) => i.id)).toEqual([]);
      expect(filterInsertMenuItems("가로").map((i) => i.id)).toEqual(["divider"]);
    });

    it("대소문자 무관 부분 일치", () => {
      expect(filterInsertMenuItems("URL").map((i) => i.id)).toEqual(["image"]);
    });
  });

  // W7 T2 — slashMenu의 Suggestion "command" 분기(action: "openEmoji")를 Editor 인스턴스로
  // 직접 검증한다. onStateChange가 매 onStart/onUpdate마다 넘겨주는 command 콜백이 곧
  // Suggestion 내부에서 이 파일의 `command: ({ editor, range, props }) => {...}` 핸들러로
  // 이어지므로, 이 콜백을 직접 호출하면 InsertMenu.select/실사용자 클릭 없이도 그 분기를
  // 그대로 실행하게 된다(플러그인 내부를 우회 노출할 필요가 없었다).
  describe("SlashMenu 확장 — Suggestion command 경유 직접 호출", () => {
    it("'/' 입력으로 팝업이 뜨고, emoji 항목의 command를 호출하면 onOpenEmoji가 불리고 문서는 바뀌지 않는다", async () => {
      const onOpenEmoji = vi.fn();
      let latest: { items: SlashItem[]; command: (item: SlashItem) => void } | null = null;
      const editor = new Editor({
        extensions: [
          ...buildBaseExtensions(),
          SlashMenu.configure({
            onStateChange: (state) => {
              latest = state;
            },
            onOpenEmoji,
          }),
        ],
        content: parseMarkdown(""),
      });

      editor.commands.insertContent("/");
      // Suggestion 플러그인의 view.update는 async(items()를 await한 뒤 onStart를 호출)이므로
      // 마이크로태스크 한 틱을 흘려보내야 한다 — App.w4-autocomplete.test.tsx의 동일 패턴.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(latest).not.toBeNull();
      const emojiItem = latest!.items.find((i) => i.id === "emoji");
      expect(emojiItem).toBeDefined();

      latest!.command(emojiItem!);

      expect(onOpenEmoji).toHaveBeenCalledTimes(1);
      // command 핸들러가 "/" 트리거 범위(range)를 지우기만 하고, run()은 호출하지 않으므로
      // 문서에는 아무 텍스트도 남지 않는다.
      expect(serializeMarkdown(editor.getJSON()).trim()).toBe("");
      editor.destroy();
    });

    it("'/' 입력으로 emoji가 아닌 항목(h1)의 command를 호출하면 onOpenEmoji 없이 run이 실행된다", async () => {
      const onOpenEmoji = vi.fn();
      let latest: { items: SlashItem[]; command: (item: SlashItem) => void } | null = null;
      const editor = new Editor({
        extensions: [
          ...buildBaseExtensions(),
          SlashMenu.configure({
            onStateChange: (state) => {
              latest = state;
            },
            onOpenEmoji,
          }),
        ],
        content: parseMarkdown(""),
      });

      editor.commands.insertContent("/");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(latest).not.toBeNull();
      const h1Item = latest!.items.find((i) => i.id === "h1")!;

      latest!.command(h1Item);

      expect(onOpenEmoji).not.toHaveBeenCalled();
      expect(editor.isActive("heading", { level: 1 })).toBe(true);
      editor.destroy();
    });
  });
});

/**
 * "ALM 이슈"(W3, 설계 2026-11-08 §4.4) — ALM이 설치된 곳에서만 보이고, 키를 받아
 * `[KEY](/alm/browse/KEY)` 링크를 넣는다. 형식이 틀리면 넣지 않고 안내한다.
 */
describe("슬래시 메뉴 — ALM 이슈", () => {
  beforeEach(() => {
    localStorage.clear();
    __resetPlatformFeaturesForTest();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    __resetPlatformFeaturesForTest();
  });

  it("설치 옵션을 받기 전에는 숨긴다(모르면 꺼짐)", () => {
    expect(filterSlashItems("ALM").map((i) => i.id)).toEqual([]);
  });

  it("products.alm이면 슬래시 메뉴·요소 브라우저 양쪽에 보인다", async () => {
    await getPlatformFeatures(); // 목업 기본값 — 전 제품 설치

    expect(filterSlashItems("ALM").map((i) => i.id)).toEqual(["almIssue"]);
    expect(filterInsertMenuItems("이슈").map((i) => i.id)).toContain("almIssue");
  });

  it("ALM이 꺼진 설치(PLATFORM_PRODUCTS=wiki,board)에서는 숨긴다", async () => {
    localStorage.setItem(
      MOCK_FEATURES_KEY,
      JSON.stringify({ search: { mode: "lite" }, products: { wiki: true, alm: false, board: true, agent: false } }),
    );
    await getPlatformFeatures();

    expect(filterSlashItems("ALM").map((i) => i.id)).toEqual([]);
    expect(filterInsertMenuItems("이슈").map((i) => i.id)).not.toContain("almIssue");
  });

  /** run(editor)이 연 입력 팝오버 요청을 붙잡는다(WIKI-1 B2 — window.prompt 대체). */
  function captureInlinePrompt(editor: Editor) {
    const requests: InlinePromptRequest[] = [];
    const unregister = registerInlinePromptHost(editor, (request) => requests.push(request));
    return { requests, unregister };
  }

  it("키를 입력 팝오버로 받아 정규 주소 링크를 넣는다 — 소문자도 대문자로", () => {
    const promptSpy = vi.spyOn(window, "prompt");
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("관련:") });
    editor.commands.setTextSelection(editor.state.doc.content.size);
    const { requests } = captureInlinePrompt(editor);

    SLASH_ITEMS.find((i) => i.id === "almIssue")!.run(editor);

    expect(requests).toHaveLength(1);
    expect(requests[0].label).toBe("ALM 이슈 키");
    expect(requests[0].onSubmit(" plat-12 ")).toBeNull();
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("관련:[PLAT-12](/alm/browse/PLAT-12)");
    expect(promptSpy).not.toHaveBeenCalled();
    editor.destroy();
  });

  it("형식이 틀린 키는 넣지 않고 필드 아래 안내 문구를 돌려준다(alert 없음)", () => {
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    const { requests } = captureInlinePrompt(editor);

    SLASH_ITEMS.find((i) => i.id === "almIssue")!.run(editor);

    expect(requests[0].onSubmit("PLAT12")).toEqual(expect.stringContaining("이슈 키 형식이 아닙니다"));
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("본문");
    expect(alert).not.toHaveBeenCalled();
    editor.destroy();
  });

  it("입력을 취소하면(제출 없이 닫힘) 아무것도 하지 않는다", () => {
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    const { requests, unregister } = captureInlinePrompt(editor);

    SLASH_ITEMS.find((i) => i.id === "almIssue")!.run(editor);
    unregister();

    expect(requests).toHaveLength(1);
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("본문");
    expect(alert).not.toHaveBeenCalled();
    editor.destroy();
  });

  it("submitAlmIssueKey — 성공은 null, 실패는 안내 문구", () => {
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("") });
    expect(submitAlmIssueKey(editor, "abc")).toBe(ALM_ISSUE_KEY_ERROR);
    expect(submitAlmIssueKey(editor, "ALM-7")).toBeNull();
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("[ALM-7](/alm/browse/ALM-7)");
    editor.destroy();
  });
});

/** WIKI-1 B1 — 별칭·초성·공백 검색, 그룹·최근 사용, 닫힘 규칙, 키보드 순회 */
describe("슬래시 메뉴 — 검색·그룹·닫힘 규칙(WIKI-1 B1)", () => {
  beforeEach(() => localStorage.clear());

  it("한·영 별칭으로 찾는다 — toc·table·h1·체크·코드·status", () => {
    expect(filterSlashItems("toc").map((i) => i.id)).toEqual(["toc"]);
    expect(filterSlashItems("table")[0].id).toBe("table");
    expect(filterSlashItems("h1")[0].id).toBe("h1");
    expect(filterSlashItems("체크")[0].id).toBe("task");
    expect(filterSlashItems("코드")[0].id).toBe("code");
    expect(filterSlashItems("STATUS")[0].id).toBe("status");
  });

  it("초성으로 찾는다 — ㅁㅊ → 목차", () => {
    expect(filterSlashItems("ㅁㅊ").map((i) => i.id)).toContain("toc");
  });

  it("공백이 든 검색어도 찾는다 — 공백 유무와 무관", () => {
    expect(filterSlashItems("속성 보고서").map((i) => i.id)).toEqual(["propertiesReport"]);
    expect(filterSlashItems("속성보고서").map((i) => i.id)).toEqual(["propertiesReport"]);
    expect(filterSlashItems("최근 업데이트")[0].id).toBe("recentlyUpdated");
  });

  it("빈 검색어는 그룹 순으로 헤더를 달고, 최근 사용(최대 5)을 맨 위에 둔다", () => {
    const plain = buildSlashMenuEntries("");
    expect(plain[0]).toEqual({ item: expect.objectContaining({ id: "h1" }), group: "기본 서식" });
    const groupsInOrder = [...new Set(plain.map((e) => e.group))];
    expect(groupsInOrder).toEqual(["기본 서식", "목록", "패널·강조", "레이아웃", "미디어", "매크로"]);

    const recents = buildSlashMenuEntries("", { recents: ["table", "toc", "없는항목"] });
    expect(recents.slice(0, 2).map((e) => [e.item.id, e.group])).toEqual([
      ["table", "최근 사용"],
      ["toc", "최근 사용"],
    ]);
  });

  it("검색어가 있으면 그룹 없는 평면 목록이고, 같은 정도로 맞으면 최근 사용이 위로 온다", () => {
    const entries = buildSlashMenuEntries("제목", { recents: ["h3"] });
    expect(entries.every((e) => e.group === undefined)).toBe(true);
    expect(entries.map((e) => e.item.id)).toEqual(["h3", "h1", "h2"]);
  });

  async function mountWithSlashMenu() {
    let latest: SlashMenuState | null = null;
    const editor = new Editor({
      extensions: [
        ...buildBaseExtensions(),
        SlashMenu.configure({ onStateChange: (state) => { latest = state; } }),
      ],
      content: parseMarkdown(""),
    });
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const type = async (text: string) => {
      // 문자열 insertContent는 HTML로 해석돼 공백 하나가 접힌다 — 텍스트 노드로 넣는다
      editor.commands.insertContent({ type: "text", text });
      await flush();
    };
    const key = (k: string) => {
      const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
      editor.view.dom.dispatchEvent(event);
      return event.defaultPrevented;
    };
    return { editor, type, key, flush, state: () => latest };
  }

  it("결과 0건이면 빈 목록 상태(결과 없음)를 보내고, 그 상태에서 공백을 치면 닫는다", async () => {
    const m = await mountWithSlashMenu();
    await m.type("/");
    expect(m.state()?.items.length).toBeGreaterThan(0);
    await m.type("zzqq");
    expect(m.state()).not.toBeNull();
    expect(m.state()!.items).toEqual([]);
    await m.type(" ");
    expect(m.state()).toBeNull();
    m.editor.destroy();
  });

  it("결과가 있는 동안에는 공백을 쳐도 열려 있다 — '/속성 보고서'", async () => {
    const m = await mountWithSlashMenu();
    await m.type("/속성 ");
    expect(m.state()).not.toBeNull();
    await m.type("보고서");
    expect(m.state()!.items.map((i) => i.id)).toEqual(["propertiesReport"]);
    m.editor.destroy();
  });

  it("'/ '처럼 슬래시 바로 뒤 공백이면 메뉴를 열지 않는다", async () => {
    const m = await mountWithSlashMenu();
    await m.type("/ ");
    expect(m.state()).toBeNull();
    m.editor.destroy();
  });

  it("Esc로 닫으면 같은 '/'에서 이어 쳐도 다시 열리지 않는다", async () => {
    const m = await mountWithSlashMenu();
    await m.type("/제");
    expect(m.state()).not.toBeNull();
    expect(m.key("Escape")).toBe(true);
    expect(m.state()).toBeNull();
    await m.type("목");
    expect(m.state()).toBeNull();
    m.editor.destroy();
  });

  it("Home/End/PageDown·화살표·Tab/Shift+Tab으로 하이라이트를 옮기고, Enter로 고른다", async () => {
    const m = await mountWithSlashMenu();
    await m.type("/");
    const count = m.state()!.items.length;
    m.key("End");
    expect(m.state()!.highlight).toBe(count - 1);
    m.key("Home");
    expect(m.state()!.highlight).toBe(0);
    m.key("PageDown");
    expect(m.state()!.highlight).toBe(5);
    m.key("ArrowUp");
    expect(m.state()!.highlight).toBe(4);
    // Tab/Shift+Tab = ↓/↑(컨플루언스) — 고르지 않고 이동만 한다
    expect(m.key("Tab")).toBe(true);
    expect(m.state()!.highlight).toBe(5);
    const shiftTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    m.editor.view.dom.dispatchEvent(shiftTab);
    expect(m.state()!.highlight).toBe(4);
    m.state()!.setHighlight(1);
    expect(m.state()!.highlight).toBe(1);
    const picked = m.state()!.items[1];
    expect(m.key("Enter")).toBe(true);
    expect(picked.id).toBe("h2");
    expect(m.editor.isActive("heading", { level: 2 })).toBe(true);
    // 고른 항목은 최근 사용에 남는다
    expect(buildSlashMenuEntries("", { recents: loadSlashRecents() })[0].item.id).toBe("h2");
    m.editor.destroy();
  });

  it("전각 '／'로도 열리고, 단어에 붙은 'abc/'에서는 열리지 않는다", async () => {
    const m = await mountWithSlashMenu();
    await m.type("／");
    expect(m.state()?.items.length).toBeGreaterThan(0);
    m.key("Escape");
    await m.type(" abc/");
    expect(m.state()).toBeNull();
    m.editor.destroy();
  });

  it("IME 조합 중 Enter(keyCode 229)는 항목을 고르지 않는다", async () => {
    const m = await mountWithSlashMenu();
    await m.type("/");
    const composing = new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true });
    m.editor.view.dom.dispatchEvent(composing);
    // 메뉴가 Enter를 먹지 않았다 — 첫 행(제목 1)이 적용되지도, 최근 사용에 남지도 않는다
    expect(m.editor.isActive("heading")).toBe(false);
    expect(loadSlashRecents()).toEqual([]);
    m.editor.destroy();
  });
});
