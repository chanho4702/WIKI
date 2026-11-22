import { describe, expect, it } from "vitest";
import type { JSONContent } from "@tiptap/core";
import { parseMarkdown, serializeMarkdown } from "../markdown";
import { escapeCellPipes } from "./tableMarkdown";

/**
 * 표 셀 안의 `|` 왕복(WIKI-2 실측 결함) — 내장 직렬화기는 `\|`를 맨 `|`로 되써 셀을 쪼갰다.
 * 정규식 리터럴의 역슬래시 혼동을 피하려고 `\`는 BS로 조립한다.
 */
const BS = "\\";
const roundtrip = (md: string) => serializeMarkdown(parseMarkdown(md)).replace(/\r\n/g, "\n").trim();
const table = (...rows: string[]) => ["| 항목 | 값 |", "| --- | --- |", ...rows].join("\n");

function cellTexts(doc: JSONContent): string[] {
  const out: string[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === "tableCell" || node.type === "tableHeader") {
      out.push((node.content ?? []).flatMap((p) => p.content ?? []).map((t) => t.text ?? "").join(""));
      return;
    }
    (node.content ?? []).forEach(walk);
  };
  walk(doc);
  return out;
}

describe("표 셀 파이프 이스케이프 — 직렬화 대체본", () => {
  it.each([
    ["일반 글자", table(`| 검색 ${BS}| 속도 | 1 |`), ["항목", "값", "검색 | 속도", "1"]],
    ["링크 글자", table(`| [로그인 ${BS}| 개선](https://example.com/a) | 2 |`), ["항목", "값", "로그인 | 개선", "2"]],
    ["굵게", table(`| **p ${BS}| q** | 3 |`), ["항목", "값", "p | q", "3"]],
    ["인라인 코드", table(`| \`a ${BS}| b\` | 4 |`), ["항목", "값", "a | b", "4"]],
    ["머리 행", `| 이름 ${BS}| 별칭 | 값 |\n| --- | --- |\n| x | y |`, ["이름 | 별칭", "값", "x", "y"]],
  ])("%s: `\\|`가 셀 내용 `|`로 읽히고 그대로 되써진다", (_name, md, cells) => {
    expect(cellTexts(parseMarkdown(md))).toEqual(cells);
    const once = roundtrip(md);
    expect(once).toBe(md);
    expect(roundtrip(once)).toBe(md);
  });

  it("글자 역슬래시 바로 뒤의 파이프도 셀 구분자가 아니다", () => {
    // 셀 내용이 `a\|b`(글자 역슬래시 + 파이프)인 문서
    const md = table(`| a${BS}${BS}${BS}|b | 5 |`);
    expect(cellTexts(parseMarkdown(md))).toEqual(["항목", "값", `a${BS}|b`, "5"]);
    expect(roundtrip(md)).toBe(md);
  });

  it("편집기에서 셀에 `|`를 쳐 넣은 문서도 저장하면 이스케이프된다", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [{
        type: "table",
        content: [
          { type: "tableRow", content: ["항목", "값"].map((text) => ({
            type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text }] }],
          })) },
          { type: "tableRow", content: ["a | b", "c"].map((text) => ({
            type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text }] }],
          })) },
        ],
      }],
    };
    expect(serializeMarkdown(doc).trim()).toBe(table(`| a ${BS}| b | c |`));
  });

  it("파이프 없는 셀·셀 밖 글자는 바뀌지 않는다", () => {
    const md = ["앞 문단 a | b", "", table("| x | y |")].join("\n");
    expect(roundtrip(md)).toBe(md);
    expect(escapeCellPipes("x")).toBe("x");
  });
});
