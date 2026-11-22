import { describe, expect, it } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import { parseMarkdown, serializeMarkdown } from "../markdown";
import { buildBaseExtensions } from "./base";

const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();
const roundTrip = (md: string) => normalize(serializeMarkdown(parseMarkdown(md)));
const BS = "\\";

function inlineOf(md: string): JSONContent[] {
  return parseMarkdown(md).content?.[0]?.content ?? [];
}

describe("상태 배지 — 왕복", () => {
  const CASES = [
    ":status[진행 중]{.info}",
    "상태: :status[완료]{.success} 입니다",
    `:status${BS}[진행 중${BS}]{.info}`,
    "**굵게** :status[위험]{.danger} 와 :status[보류]{.neutral}",
  ];

  it.each(CASES)("%s", (md) => {
    expect(inlineOf(md).some((n) => n.type === "statusLozenge")).toBe(true);
    expect(roundTrip(md)).toBe(md);
    expect(roundTrip(roundTrip(md))).toBe(md);
  });

  it("속성을 읽는다", () => {
    const node = inlineOf("앞 :status[검토 중]{.warning}").find((n) => n.type === "statusLozenge");
    expect(node?.attrs).toMatchObject({ text: "검토 중", appearance: "warning", escaped: false });
  });

  it("표 셀 안의 배지도 노드가 되고 왕복한다", () => {
    const md = "| 항목 | 값 |\n| --- | --- |\n| 상태 | :status[완료]{.success} |";
    expect(roundTrip(md)).toBe(md);
    expect(JSON.stringify(parseMarkdown(md))).toContain("statusLozenge");
  });
});

describe("상태 배지 — 모르는 형식은 텍스트로 보존", () => {
  it("모르는 appearance는 노드가 되지 않고 원문 그대로다", () => {
    expect(inlineOf(":status[뭔가]{.purple}").some((n) => n.type === "statusLozenge")).toBe(false);
    // 예전 편집기와 같은 결과(대괄호 이스케이프) — 내용은 하나도 잃지 않는다
    expect(roundTrip(":status[뭔가]{.purple}")).toBe(`:status${BS}[뭔가${BS}]{.purple}`);
  });

  it("빈 텍스트·속성 없는 형태는 매칭하지 않는다", () => {
    expect(inlineOf(":status[]{.info}").some((n) => n.type === "statusLozenge")).toBe(false);
    expect(inlineOf(":status[x]").some((n) => n.type === "statusLozenge")).toBe(false);
  });
});

describe("insertStatus", () => {
  it("커서 위치에 배지를 넣고 선택한다 — 표준 지시자로 저장된다", () => {
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("상태:") });
    try {
      editor.chain().focus("end").insertStatus({ text: "완료", appearance: "success" }).run();
      expect(editor.state.selection.constructor.name).toBe("NodeSelection");
      expect(normalize(serializeMarkdown(editor.getJSON()))).toBe("상태: :status[완료]{.success}");
    } finally {
      editor.destroy();
    }
  });
});
