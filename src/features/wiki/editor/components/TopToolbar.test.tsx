import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor } from "@tiptap/core";
import { buildBaseExtensions } from "../extensions/base";
import { parseMarkdown, serializeMarkdown } from "../markdown";
import { TopToolbar } from "./TopToolbar";
import { LinkEditHost } from "./LinkEditPopover";
import { InlinePromptHost } from "./InlinePromptPopover";
import { chooseOption } from "../../../../app/selectTestUtils";

describe("TopToolbar", () => {
  it("블록 타입 셀렉트로 문단을 제목1로 바꾼다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    editor.commands.selectAll();
    render(<TopToolbar editor={editor} />);
    const block = screen.getByRole("combobox", { name: "블록 타입" });
    expect(block).toHaveTextContent("본문");
    await chooseOption(user, block, "제목 1");
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("# 본문");
    expect(block).toHaveTextContent("제목 1");
    editor.destroy();
  });

  it("굵게 토글 후 셀렉션이 바뀌면 활성 상태가 갱신된다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    editor.commands.selectAll();
    render(<TopToolbar editor={editor} />);
    const bold = screen.getByRole("button", { name: "굵게" });
    await user.click(bold);
    expect(bold).toHaveAttribute("aria-pressed", "true");
    editor.destroy();
  });

  it("실행 취소 버튼이 마지막 변경을 되돌린다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    editor.commands.insertContentAt(editor.state.doc.content.size, "추가");
    render(<TopToolbar editor={editor} />);
    await user.click(screen.getByRole("button", { name: "실행 취소" }));
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("본문");
    editor.destroy();
  });

  // WIKI-1 B2 — BubbleToolbar.test.tsx와 같은 패턴. window.prompt 대신 인라인 링크 팝오버가 URL을 받는다.
  it("링크 버튼은 링크 팝오버로 URL을 받아 선택 텍스트에 링크를 건다", async () => {
    const user = userEvent.setup();
    const promptSpy = vi.spyOn(window, "prompt");
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    editor.commands.selectAll();
    render(
      <>
        <TopToolbar editor={editor} />
        <LinkEditHost editor={editor} spaceId="sp1" />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "링크" }));
    const dialog = screen.getByRole("form", { name: "링크" });
    await user.type(within(dialog).getByRole("combobox", { name: "URL 또는 문서 검색" }), "example.com");
    await user.keyboard("{Enter}");
    // 스킴 없는 도메인은 https://를 붙여 건다
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("[본문](https://example.com)");
    expect(promptSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
    editor.destroy();
  });

  it("이미지 버튼은 입력 팝오버로 URL을 받아 이미지 노드를 삽입한다", async () => {
    const user = userEvent.setup();
    const promptSpy = vi.spyOn(window, "prompt");
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("") });
    render(
      <>
        <TopToolbar editor={editor} />
        <InlinePromptHost editor={editor} />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "이미지" }));
    const dialog = screen.getByRole("form", { name: "이미지 URL" });
    await user.type(within(dialog).getByRole("textbox", { name: "이미지 URL" }), "https://example.com/a.png");
    await user.click(within(dialog).getByRole("button", { name: "삽입" }));
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("![](https://example.com/a.png)");
    expect(screen.queryByRole("form", { name: "이미지 URL" })).not.toBeInTheDocument();
    expect(promptSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
    editor.destroy();
  });

  it("이미지 URL 입력을 취소하면(취소 버튼·Esc) 아무것도 삽입되지 않는다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    render(
      <>
        <TopToolbar editor={editor} />
        <InlinePromptHost editor={editor} />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "이미지" }));
    await user.type(screen.getByRole("textbox", { name: "이미지 URL" }), "https://example.com/a.png");
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("form", { name: "이미지 URL" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "이미지" }));
    await user.type(screen.getByRole("textbox", { name: "이미지 URL" }), "https://example.com/b.png");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("form", { name: "이미지 URL" })).not.toBeInTheDocument();
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("본문");
    editor.destroy();
  });

  it("이미지 URL이 http(s)가 아니면 넣지 않고 필드 아래에 안내한다", async () => {
    const user = userEvent.setup();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    render(
      <>
        <TopToolbar editor={editor} />
        <InlinePromptHost editor={editor} />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "이미지" }));
    const field = screen.getByRole("textbox", { name: "이미지 URL" });
    await user.type(field, "javascript:alert(1)");
    await user.keyboard("{Enter}");
    expect(screen.getByText("http:// 또는 https:// 주소를 입력하세요.")).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(serializeMarkdown(editor.getJSON()).trim()).toBe("본문");
    editor.destroy();
  });

  // W7 T2 — InsertMenu(+ 버튼)의 "이모지" 항목은 run이 no-op이라 TopToolbar가 넘긴 onOpenEmoji로
  // 위임돼야 한다. controlled emojiPickerOpen/onEmojiPickerOpenChange를 함께 넘겨 배선을 검증한다.
  it("InsertMenu에서 '이모지' 항목을 선택하면 onEmojiPickerOpenChange(true)가 호출된다", async () => {
    const user = userEvent.setup();
    const onEmojiPickerOpenChange = vi.fn();
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    render(
      <TopToolbar
        editor={editor}
        emojiPickerOpen={false}
        onEmojiPickerOpenChange={onEmojiPickerOpenChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: "요소 삽입" }));
    // EmojiPicker 자체 트리거 버튼도 aria-label="이모지"라 이름이 겹친다 — InsertMenu 팝오버
    // 안(role=listbox)의 "이모지" 항목으로 범위를 좁힌다.
    const insertMenuList = screen.getByRole("listbox", { name: "요소 삽입 메뉴" });
    await user.click(within(insertMenuList).getByRole("button", { name: "이모지" }));
    expect(onEmojiPickerOpenChange).toHaveBeenCalledWith(true);
    editor.destroy();
  });

  // W7 T2 — 반쪽 제어 방지: emojiPickerOpen/onEmojiPickerOpenChange 중 하나만 넘기면(배선 실수)
  // dev 콘솔 경고를 내고 내부 상태로 폴백한다(useControlledOpenState 공용 판정).
  it("emojiPickerOpen만 넘기고 onEmojiPickerOpenChange를 빠뜨리면 콘솔 경고를 낸다", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    render(<TopToolbar editor={editor} emojiPickerOpen />);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("TopToolbar"));
    warnSpy.mockRestore();
    editor.destroy();
  });

  it("onEmojiPickerOpenChange만 넘기고 emojiPickerOpen을 빠뜨리면 콘솔 경고를 낸다", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const editor = new Editor({ extensions: buildBaseExtensions(), content: parseMarkdown("본문") });
    render(<TopToolbar editor={editor} onEmojiPickerOpenChange={() => {}} />);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("TopToolbar"));
    warnSpy.mockRestore();
    editor.destroy();
  });
});
