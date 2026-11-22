import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { normalizeHref } from "./linkCommand";
import { submitImageUrl } from "../extensions/slashMenu";
import { buildBaseExtensions } from "../extensions/base";
import { parseMarkdown } from "../markdown";

/** 프로토콜 상대 주소(`//host`)를 내부 경로로 취급하지 않는다(WIKI-1 리뷰 M5). */
describe("링크·이미지 주소 정규화", () => {
  it("내부 경로·앵커·메일·http(s)는 그대로, //host는 https:를 붙여 외부 주소임을 드러낸다", () => {
    expect(normalizeHref("/spaces/sp1")).toBe("/spaces/sp1");
    expect(normalizeHref("#절")).toBe("#절");
    expect(normalizeHref("mailto:a@b.c")).toBe("mailto:a@b.c");
    expect(normalizeHref("https://x.y")).toBe("https://x.y");
    expect(normalizeHref("//evil.example/x")).toBe("https://evil.example/x");
    expect(normalizeHref("example.com")).toBe("https://example.com");
  });

  it("이미지 URL은 //host를 거부하고 내부 경로·http(s)는 받는다", () => {
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("") });
    try {
      expect(submitImageUrl(editor, "//evil.example/x.png")).not.toBeNull();
      expect(submitImageUrl(editor, "/wiki/a.png")).toBeNull();
      expect(submitImageUrl(editor, "https://x.y/a.png")).toBeNull();
    } finally {
      editor.destroy();
    }
  });
});
