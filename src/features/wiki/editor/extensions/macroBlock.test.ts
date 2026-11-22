import { describe, expect, it } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import { parseMarkdown, serializeMarkdown } from "../markdown";
import { buildBaseExtensions } from "./base";
import { parseMacroLine, serializeMacro } from "./macroBlock";

const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();
const roundTrip = (md: string) => normalize(serializeMarkdown(parseMarkdown(md)));
const BS = "\\";

function firstNode(md: string): JSONContent | undefined {
  return parseMarkdown(md).content?.[0];
}

describe("매크로 블록 — 저장 문법 왕복(바이트 보존)", () => {
  const CASES: Array<{ name: string; md: string; kind: string }> = [
    { name: "목차", md: "::toc", kind: "toc" },
    { name: "라벨별 문서 목록", md: "::pages-by-label[프로젝트]", kind: "pagesByLabel" },
    { name: "라벨별 문서 목록(이스케이프 저장형)", md: `::pages-by-label${BS}[라벨${BS}]`, kind: "pagesByLabel" },
    { name: "라벨별 문서 목록(빈 라벨)", md: "::pages-by-label[]", kind: "pagesByLabel" },
    { name: "최근 업데이트(limit)", md: "::recently-updated{limit=5}", kind: "recentlyUpdated" },
    { name: "최근 업데이트(속성 없음)", md: "::recently-updated", kind: "recentlyUpdated" },
    { name: "속성 보고서", md: "::properties-report[프로젝트]", kind: "propertiesReport" },
    { name: "속성 보고서(이스케이프)", md: `::properties-report${BS}[프로젝트${BS}]`, kind: "propertiesReport" },
    { name: "발췌 포함", md: "::excerpt-include[팀 규칙]", kind: "excerptInclude" },
    { name: "발췌 포함(빈 제목)", md: "::excerpt-include[]", kind: "excerptInclude" },
    { name: "블록 수식", md: "$$ E = mc^2 $$", kind: "math" },
    // 문단 텍스트였을 때는 직렬화기가 `_`·`*`를 이스케이프해 LaTeX가 바뀌었다 — 이제 원문 그대로
    { name: "블록 수식(밑줄·별표)", md: "$$ a_1 * b_2 $$", kind: "math" },
  ];

  it.each(CASES)("$name", ({ md, kind }) => {
    expect(firstNode(md)).toMatchObject({ type: "macroBlock", attrs: { kind } });
    expect(roundTrip(md)).toBe(md);
    // 고정점 — 두 번째 왕복도 같다
    expect(roundTrip(roundTrip(md))).toBe(md);
  });

  it("주변 문단과 함께 있어도 줄 구조가 그대로다", () => {
    const md = "# 제목\n\n::toc\n\n본문 문단\n\n::recently-updated{limit=3}\n\n끝";
    expect(roundTrip(md)).toBe(md);
  });

  it("이스케이프된 목차도 목차가 되고, 그 형태를 기억해 원문 그대로 저장한다(escaped)", () => {
    expect(firstNode(`${BS}:${BS}:toc`)).toMatchObject({ type: "macroBlock", attrs: { kind: "toc" } });
    expect(roundTrip(`${BS}:${BS}:toc`)).toBe(`${BS}:${BS}:toc`);
  });
});

describe("매크로 블록 — 매칭하지 않는 것(문단으로 보존)", () => {
  const PARAGRAPHS = [
    "이 문서에서 ::toc 문법을 설명한다",
    "앞 ::pages-by-label[라벨] 뒤",
    "::recently-updated{limit=\"5\"}",
    "::recently-updated{count=5}",
    "인라인 $$ x $$ 수식",
    "$$E=mc^2$$",
    "::unknown-macro[값]",
  ];

  it.each(PARAGRAPHS)("%s", (md) => {
    expect(firstNode(md)?.type).toBe("paragraph");
  });

  it("문단의 둘째 줄에 온 지시자는 문단을 끊지 않는다(soft break 보존)", () => {
    const doc = parseMarkdown("문장입니다\n::toc");
    expect(doc.content).toHaveLength(1);
    expect(doc.content?.[0].type).toBe("paragraph");
  });

  it("지시자 다음 줄에 문장이 이어지면 예전처럼 한 문단이다", () => {
    expect(firstNode("$$ x $$\n이어지는 문장")?.type).toBe("paragraph");
  });

  it("마이그레이션 형태가 아닌 인라인 수식은 그대로 둔다", () => {
    expect(roundTrip("인라인 $a^2 + b^2 = c^2$ 수식")).toBe("인라인 $a^2 + b^2 = c^2$ 수식");
  });
});

describe("parseMacroLine / serializeMacro", () => {
  it("역함수다", () => {
    for (const line of ["::toc", "::pages-by-label[a]", `::excerpt-include${BS}[b${BS}]`, "::recently-updated", "$$ x^2 $$"]) {
      const attrs = parseMacroLine(line);
      expect(attrs).not.toBeNull();
      expect(serializeMacro(attrs!)).toBe(line);
    }
  });

  it("인자에서 문법을 깨는 문자를 뺀다", () => {
    expect(serializeMacro({ kind: "pagesByLabel", value: "a]b\n[c", limit: null, escaped: false })).toBe("::pages-by-label[abc]");
  });
});

describe("매크로 블록 명령", () => {
  function editorWith(md: string) {
    return new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown(md) });
  }

  it("insertMacro는 빈 문단 자리를 매크로로 바꾸고 노드를 선택한다", () => {
    const editor = editorWith("앞 문단\n\n");
    try {
      editor.chain().focus("end").insertMacro("pagesByLabel").run();
      const json = editor.getJSON();
      const macro = json.content?.find((n) => n.type === "macroBlock");
      expect(macro?.attrs).toMatchObject({ kind: "pagesByLabel", value: "" });
      expect(editor.state.selection.constructor.name).toBe("NodeSelection");
      expect(normalize(serializeMarkdown(json))).toContain("::pages-by-label[]");
    } finally {
      editor.destroy();
    }
  });

  it("목차는 설정이 없어 openMacroConfig가 거부된다", () => {
    const editor = editorWith("");
    try {
      editor.chain().insertMacro("toc").run();
      expect(editor.commands.openMacroConfig()).toBe(false);
    } finally {
      editor.destroy();
    }
  });
});

describe("슬래시 메뉴 매크로 항목 — 넣는 결과가 저장 문법으로 왕복한다", () => {
  async function insertBySlash(id: string) {
    const { SLASH_ITEMS } = await import("./slashMenu");
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("") });
    try {
      SLASH_ITEMS.find((i) => i.id === id)!.run(editor);
      return normalize(serializeMarkdown(editor.getJSON()));
    } finally {
      editor.destroy();
    }
  }

  it.each([
    ["toc", "::toc"],
    ["pagesByLabel", "::pages-by-label[]"],
    ["propertiesReport", "::properties-report[]"],
    ["excerptInclude", "::excerpt-include[]"],
    ["recentlyUpdated", "::recently-updated{limit=5}"],
    ["status", ":status[진행 중]{.info}"],
  ])("%s → %s", async (id, expected) => {
    const md = await insertBySlash(id);
    expect(md).toBe(expected);
    expect(roundTrip(md)).toBe(md);
  });

  it("페이지 속성은 마커 문단 사이의 진짜 표(상태 셀은 배지)로 들어가고 왕복한다", async () => {
    const md = await insertBySlash("properties");
    expect(md).toBe(
      ":::properties\n\n| 항목 | 값 |\n| --- | --- |\n| 담당자 |  |\n| 상태 | :status[진행 중]{.info} |\n\n:::",
    );
    expect(roundTrip(md)).toBe(md);
  });
});

describe("삽입 차단(공동 편집 방에 이전 스키마 참여자, WIKI-1)", () => {
  it("막혀 있으면 insertMacro·insertStatus·페이지 속성이 아무것도 넣지 않는다", async () => {
    const { setMacroInsertionBlocked } = await import("./macroBlock");
    const { SLASH_ITEMS } = await import("./slashMenu");
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    try {
      setMacroInsertionBlocked(editor, true);
      expect(editor.chain().focus("end").insertMacro("toc").run()).toBe(false);
      expect(editor.chain().focus("end").insertStatus().run()).toBe(false);
      SLASH_ITEMS.find((i) => i.id === "properties")!.run(editor);
      expect(normalize(serializeMarkdown(editor.getJSON()))).toBe("본문");

      setMacroInsertionBlocked(editor, false);
      expect(editor.chain().focus("end").insertMacro("toc").run()).toBe(true);
    } finally {
      editor.destroy();
    }
  });
});

describe("수식 저장 형식 방어(Codex P2)", () => {
  it("줄바꿈은 공백으로 접어 한 줄 문법을 지킨다 — 다시 읽으면 같은 수식 노드다", () => {
    const line = serializeMacro({ kind: "math", value: "a = b\n  + c", limit: null, escaped: false });
    expect(line).toBe("$$ a = b + c $$");
    expect(parseMacroLine(line)).toMatchObject({ kind: "math", value: "a = b + c" });
  });

  it("본문의 $$는 지우지 않는다(유실 금지) — 팝오버가 막는 값이고, 와도 문단으로 열화될 뿐 글자는 남는다", async () => {
    const { mathLatexError, MATH_DELIMITER_ERROR } = await import("./macroBlock");
    expect(mathLatexError("x $$ y")).toBe(MATH_DELIMITER_ERROR);
    expect(mathLatexError("x $ y")).toBeNull();
    const line = serializeMacro({ kind: "math", value: "x $$ y", limit: null, escaped: false });
    expect(line).toContain("x $$ y");
  });
});

describe("슬래시 항목 노출 — 매크로 삽입 차단 중(Codex P2)", () => {
  it("막힌 동안 매크로·상태·페이지 속성 항목은 목록에서 빠진다", async () => {
    const { setMacroInsertionBlocked } = await import("./macroBlock");
    const { buildSlashMenuEntries, filterSlashItems, MACRO_SLASH_ITEM_IDS } = await import("./slashMenu");
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("") });
    try {
      const before = buildSlashMenuEntries("", { editor }).map((e) => e.item.id);
      expect(before).toEqual(expect.arrayContaining([...MACRO_SLASH_ITEM_IDS]));
      setMacroInsertionBlocked(editor, true);
      const ids = buildSlashMenuEntries("", { editor }).map((e) => e.item.id);
      for (const id of MACRO_SLASH_ITEM_IDS) expect(ids).not.toContain(id);
      expect(ids).toContain("h1");
      expect(filterSlashItems("목차", [], editor)).toHaveLength(0);
    } finally {
      editor.destroy();
    }
  });
});

describe("슬래시 command 가드 — 목록이 그려진 뒤 차단이 켜진 경우(Codex P2)", () => {
  it("실행할 수 없으면 '/검색어'를 지우지 않고 최근 사용에도 남기지 않는다", async () => {
    const { setMacroInsertionBlocked } = await import("./macroBlock");
    const { SlashMenu } = await import("./slashMenu");
    const { loadSlashRecents } = await import("../../lib/slashRecents");
    localStorage.clear();
    let latest: { items: Array<{ id: string }>; command: (item: never) => void } | null = null;
    const editor = new Editor({
      extensions: [
        ...buildBaseExtensions(),
        SlashMenu.configure({
          onStateChange: (state) => {
            latest = state as never;
          },
        }),
      ],
      content: parseMarkdown(""),
    });
    try {
      editor.commands.insertContent("/");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const toc = latest!.items.find((i) => i.id === "toc");
      expect(toc).toBeDefined();

      setMacroInsertionBlocked(editor, true);
      latest!.command(toc as never);

      expect(editor.state.doc.textContent).toBe("/");
      expect(JSON.stringify(editor.getJSON())).not.toContain("macroBlock");
      expect(loadSlashRecents()).not.toContain("toc");
    } finally {
      editor.destroy();
    }
  });
});

describe("목록·인용 안의 지시자 — 목록 구조를 바꾸지 않는다(리뷰 C1)", () => {
  it.each([
    "- ::toc\n- item",
    "- ::toc",
    "1. $$ x $$\n2. y",
    "1. 첫째\n2. $$ a_1 $$",
    "- [ ] $$ x $$",
    "- 상위\n  - ::recently-updated{limit=3}",
    "- a\n\n  ::toc",
  ])("%s → 원문 그대로", (md) => {
    expect(roundTrip(md)).toBe(md);
    expect(JSON.stringify(parseMarkdown(md))).not.toContain("macroBlock");
  });

  it("목록 안의 대괄호 지시자는 문단 텍스트로 남아 예전 편집기와 같은 결과(대괄호 이스케이프)다 — 구조는 그대로", () => {
    const md = "- [ ] ::pages-by-label[a]\n\n- [x] 끝";
    expect(roundTrip(md)).toBe(`- [ ] ::pages-by-label${BS}[a${BS}]\n\n- [x] 끝`);
    expect(JSON.stringify(parseMarkdown(md))).not.toContain("macroBlock");
  });

  it.each(["> ::toc", "> $$ x $$", "> 인용\n>\n> ::pages-by-label[a]"])("인용 안 %s → 매크로 노드가 되고 원문 그대로", (md) => {
    expect(roundTrip(md)).toBe(md);
    expect(JSON.stringify(parseMarkdown(md))).toContain("macroBlock");
  });

  it("목록 안의 상태 배지(인라인)는 그대로 노드가 된다", () => {
    const md = "1. 배포 :status[완료]{.success}\n2. 검증";
    expect(roundTrip(md)).toBe(md);
    expect(JSON.stringify(parseMarkdown(md))).toContain("statusLozenge");
  });
});

describe("바이트 보존 — 리뷰 M1", () => {
  it.each(["::recently-updated{limit=007}", "::recently-updated{limit=05}"])("%s(앞자리 0)는 매칭하지 않고 원문 그대로", (md) => {
    expect(firstNode(md)?.type).toBe("paragraph");
    expect(roundTrip(md)).toBe(md);
  });

  it("{limit=0}은 그대로 왕복한다", () => {
    expect(roundTrip("::recently-updated{limit=0}")).toBe("::recently-updated{limit=0}");
  });
});
