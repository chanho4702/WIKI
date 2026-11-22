import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor } from "@tiptap/core";
import { buildBaseExtensions } from "../extensions/base";
import { parseMarkdown, serializeMarkdown } from "../markdown";
import { ToolbarButtons } from "./BubbleToolbar";
import { LinkEditHost } from "./LinkEditPopover";

describe("ToolbarButtons", () => {
  it("굵게 버튼이 선택 텍스트에 bold를 토글한다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    editor.commands.selectAll();
    render(<ToolbarButtons editor={editor} />);
    await user.click(screen.getByRole("button", { name: "굵게" }));
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("**본문**");
    editor.destroy();
  });

  // WIKI-1 B2 — window.prompt 대신 인라인 링크 팝오버(LinkEditHost)가 URL을 받는다
  it("링크 버튼은 링크 팝오버로 URL을 받아 링크를 건다", async () => {
    const user = userEvent.setup();
    const promptSpy = vi.spyOn(window, "prompt");
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    editor.commands.selectAll();
    render(
      <>
        <ToolbarButtons editor={editor} />
        <LinkEditHost editor={editor} spaceId="sp1" />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "링크" }));
    const dialog = screen.getByRole("form", { name: "링크" });
    await user.type(within(dialog).getByRole("combobox", { name: "URL 또는 문서 검색" }), "https://example.com");
    await user.click(within(dialog).getByRole("button", { name: "적용" }));
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("[본문](https://example.com)");
    expect(screen.queryByRole("form", { name: "링크" })).not.toBeInTheDocument();
    expect(promptSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
    editor.destroy();
  });
});


describe("ToolbarButtons — 색상 팔레트", () => {
  it("팔레트를 열어 글자색을 적용·해제한다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("색칠할 텍스트") });
    editor.commands.selectAll();
    render(<ToolbarButtons editor={editor} />);

    await user.click(screen.getByRole("button", { name: "글자 색상" }));
    await user.click(screen.getByRole("button", { name: "빨강 글자색" }));
    expect(editor.isActive("textColor", { color: "red" })).toBe(true);

    await user.click(screen.getByRole("button", { name: "글자색 제거" }));
    expect(editor.isActive("textColor")).toBe(false);
    editor.destroy();
  });

  it("배경색도 팔레트에서 적용된다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("형광펜") });
    editor.commands.selectAll();
    render(<ToolbarButtons editor={editor} />);

    await user.click(screen.getByRole("button", { name: "글자 색상" }));
    await user.click(screen.getByRole("button", { name: "노랑 배경색" }));
    expect(editor.isActive("bgColor", { color: "yellow" })).toBe(true);
    editor.destroy();
  });
});
