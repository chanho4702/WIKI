import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { createRef } from "react";
import { NodeSelection } from "@tiptap/pm/state";
import { WikiEditor, type WikiEditorHandle } from "../WikiEditor";
import { editorRegistry } from "../editorTestRegistry";
import { SLASH_ITEMS } from "../extensions/slashMenu";
import { __resetForTest, createPage, setLabels } from "../../store/wikiStore";

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
});

/**
 * 편집기를 띄우고 "이 테스트의" 에디터가 레지스트리에 오를 때까지 기다린다 — tiptap onCreate는 다음 틱이라
 * 바로 읽으면 앞 테스트의(이미 파괴된) 에디터를 잡는다. React NodeView 포털도 그 사이에 그려진다.
 */
async function renderEditor(markdown: string) {
  editorRegistry.current = null;
  const ref = createRef<WikiEditorHandle>();
  const utils = render(
    <MemoryRouter>
      <WikiEditor ref={ref} initialMarkdown={markdown} spaceId="sp1" />
    </MemoryRouter>,
  );
  await waitFor(() => expect(editorRegistry.current?.view.dom.isConnected).toBe(true));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return { ...utils, ref };
}

/** pos의 첫 매크로/상태 노드 위치 */
function nodePos(type: string): number {
  let found = -1;
  editorRegistry.current!.state.doc.descendants((node, pos) => {
    if (found < 0 && node.type.name === type) found = pos;
  });
  return found;
}

describe("매크로 블록 NodeView — 미리보기", () => {
  it("라벨별 문서 목록을 보기 화면 컴포넌트로 미리 보여 준다", async () => {
    const page = await createPage({ spaceId: "sp1", parentId: null, title: "결제 개편", type: "page", body: "x" });
    await setLabels(page.id, ["프로젝트"]);
    await renderEditor("::pages-by-label[프로젝트]");
    expect(await screen.findByRole("link", { name: "결제 개편" })).toBeInTheDocument();
  });

  it("값이 빈 매크로는 조회하지 않고 안내 상자를 그린다", async () => {
    await renderEditor("::pages-by-label[]\n\n::excerpt-include[]");
    expect(screen.getByText("라벨을 선택하세요")).toBeInTheDocument();
    expect(screen.getByText("가져올 문서를 선택하세요")).toBeInTheDocument();
  });

  it("수식은 KaTeX로 렌더하고, 오류면 원문과 오류 문구를 보인다", async () => {
    const { container } = await renderEditor("$$ E = mc^2 $$\n\n$$ \\frac{1 $$");
    expect(container.querySelector(".macro-block .katex-display")).not.toBeNull();
    const error = screen.getByRole("alert");
    expect(error).toHaveTextContent("\\frac{1");
    expect(error).toHaveTextContent("수식 오류");
  });

  it("미리보기 속 링크를 눌러도 이동하지 않는다", async () => {
    const page = await createPage({ spaceId: "sp1", parentId: null, title: "링크 문서", type: "page", body: "x" });
    await setLabels(page.id, ["팀"]);
    await renderEditor("::pages-by-label[팀]");
    const link = await screen.findByRole("link", { name: "링크 문서" });
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("`::toc` 라이브 목차", () => {
  it("현재 제목들로 목차를 그리고 제목을 추가하면 바로 갱신한다", async () => {
    await renderEditor("::toc\n\n# 개요\n\n## 설치");
    const toc = screen.getByRole("navigation", { name: "목차 미리보기" });
    expect(within(toc).getAllByRole("button").map((b) => b.textContent)).toEqual(["개요", "설치"]);

    act(() => {
      editorRegistry.current!.chain().focus("end").insertContent({
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "새 절" }],
      }).run();
    });
    await waitFor(() =>
      expect(
        within(screen.getByRole("navigation", { name: "목차 미리보기" })).getAllByRole("button").map((b) => b.textContent),
      ).toEqual(["개요", "설치", "새 절"]),
    );
  });

  it("항목을 누르면 그 제목으로 커서를 옮긴다", async () => {
    const user = userEvent.setup();
    await renderEditor("::toc\n\n# 개요\n\n## 설치");
    await user.click(await screen.findByRole("button", { name: "설치" }));
    expect(editorRegistry.current!.state.selection.$from.parent.textContent).toBe("설치");
  });

  it("제목이 없으면 안내 문구를 보여 준다", async () => {
    await renderEditor("::toc");
    expect(await screen.findByText("제목을 추가하면 목차가 만들어집니다.")).toBeInTheDocument();
  });

  it("본문 속 ::toc 언급에는 반응하지 않는다", async () => {
    await renderEditor("이 문서에서 ::toc 문법을 설명한다");
    expect(screen.queryByRole("navigation", { name: "목차 미리보기" })).not.toBeInTheDocument();
  });
});

describe("매크로 블록 — 선택·툴바·설정", () => {
  it("선택하면 편집·복제·삭제 툴바가 뜨고, 삭제하면 블록이 사라진다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("::recently-updated{limit=3}");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
    });
    const toolbar = await screen.findByRole("toolbar", { name: "최근 업데이트 매크로" });
    expect(within(toolbar).getByRole("button", { name: "편집" })).toBeInTheDocument();
    await user.click(within(toolbar).getByRole("button", { name: "복제" }));
    expect(ref.current!.getMarkdown().trim()).toBe("::recently-updated{limit=3}\n\n::recently-updated{limit=3}");

    await user.click(within(await screen.findByRole("toolbar", { name: "최근 업데이트 매크로" })).getByRole("button", { name: "삭제" }));
    expect(ref.current!.getMarkdown()).toContain("::recently-updated{limit=3}");
    expect(ref.current!.getMarkdown().match(/recently-updated/g)).toHaveLength(1);
  });

  it("목차는 설정이 없어 편집 버튼이 없다", async () => {
    await renderEditor("::toc");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
    });
    const toolbar = await screen.findByRole("toolbar", { name: "목차 매크로" });
    expect(within(toolbar).queryByRole("button", { name: "편집" })).not.toBeInTheDocument();
  });

  it("선택 상태에서 Enter(openMacroConfig)를 누르면 설정이 열리고, 입력이 바로 노드에 반영된다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("::pages-by-label[old]");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const dialog = await screen.findByRole("dialog", { name: "라벨별 문서 목록 설정" });
    const input = within(dialog).getByRole("textbox", { name: "라벨" });
    await user.clear(input);
    await user.type(input, "새라벨");
    await waitFor(() => expect(ref.current!.getMarkdown().trim()).toBe("::pages-by-label[새라벨]"));
    await user.click(within(dialog).getByRole("button", { name: "완료" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("최근 업데이트 개수를 바꾸면 limit이 바뀐다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("::recently-updated{limit=5}");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const input = await screen.findByRole("spinbutton", { name: "표시할 문서 수" });
    await user.clear(input);
    await user.type(input, "8");
    await waitFor(() => expect(ref.current!.getMarkdown().trim()).toBe("::recently-updated{limit=8}"));
  });

  it("이스케이프 저장형은 손대지 않으면 그대로, 설정을 고치면 표준 지시자로 저장된다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("::pages-by-label\\[a\\]");
    expect(ref.current!.getMarkdown().trim()).toBe("::pages-by-label\\[a\\]");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const input = within(await screen.findByRole("dialog")).getByRole("textbox", { name: "라벨" });
    await user.type(input, "b");
    await waitFor(() => expect(ref.current!.getMarkdown().trim()).toBe("::pages-by-label[ab]"));
  });
});

describe("슬래시 메뉴로 넣은 매크로", () => {
  it.each([
    ["pagesByLabel", "라벨별 문서 목록 설정"],
    ["propertiesReport", "속성 보고서 설정"],
    ["excerptInclude", "발췌 포함 설정"],
    ["math", "수식 설정"],
  ])("%s는 설정 팝오버가 자동으로 열린다", async (id, dialogName) => {
    await renderEditor("");
    act(() => {
      SLASH_ITEMS.find((i) => i.id === id)!.run(editorRegistry.current!);
    });
    expect(await screen.findByRole("dialog", { name: dialogName })).toBeInTheDocument();
    expect(editorRegistry.current!.state.selection).toBeInstanceOf(NodeSelection);
  });

  it("목차·최근 업데이트는 설정 없이 바로 들어간다", async () => {
    await renderEditor("");
    act(() => {
      SLASH_ITEMS.find((i) => i.id === "toc")!.run(editorRegistry.current!);
    });
    expect(await screen.findByRole("navigation", { name: "목차 미리보기" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("수식을 아무것도 쓰지 않고 닫으면 블록을 거둔다(빈 `$$ $$`를 남기지 않는다)", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("");
    act(() => {
      SLASH_ITEMS.find((i) => i.id === "math")!.run(editorRegistry.current!);
    });
    const dialog = await screen.findByRole("dialog", { name: "수식 설정" });
    await user.click(within(dialog).getByRole("button", { name: "완료" }));
    await waitFor(() => expect(ref.current!.getMarkdown().trim()).toBe(""));
  });

  it("수식 입력은 미리보기와 함께 노드에 반영된다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("");
    act(() => {
      SLASH_ITEMS.find((i) => i.id === "math")!.run(editorRegistry.current!);
    });
    const dialog = await screen.findByRole("dialog", { name: "수식 설정" });
    await user.type(within(dialog).getByRole("textbox", { name: "LaTeX" }), "a_1");
    await waitFor(() => expect(ref.current!.getMarkdown().trim()).toBe("$$ a_1 $$"));
    expect(within(dialog).getByLabelText("수식 미리보기").querySelector(".katex")).not.toBeNull();
  });
});

describe("상태 배지 NodeView", () => {
  it("슬래시 '상태'로 넣으면 팝오버가 열리고, 색·텍스트가 바로 반영된다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("");
    act(() => {
      SLASH_ITEMS.find((i) => i.id === "status")!.run(editorRegistry.current!);
    });
    const dialog = await screen.findByRole("dialog", { name: "상태 편집" });
    await user.click(within(dialog).getByRole("button", { name: "초록" }));
    expect(ref.current!.getMarkdown().trim()).toBe(":status[진행 중]{.success}");

    const input = within(dialog).getByRole("textbox", { name: "상태 텍스트" });
    await user.clear(input);
    await user.type(input, "배포됨{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(ref.current!.getMarkdown().trim()).toBe(":status[배포됨]{.success}");
  });

  it("프리셋을 고르면 텍스트와 색이 함께 바뀐다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("상태 :status[진행 중]{.info}");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("statusLozenge"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const dialog = await screen.findByRole("dialog", { name: "상태 편집" });
    await user.click(within(within(dialog).getByRole("group", { name: "추천 상태" })).getByText("위험"));
    expect(ref.current!.getMarkdown().trim()).toBe("상태 :status[위험]{.danger}");
  });

  it("추천 칩은 문서에 이미 쓰인 상태를 먼저(중복 없이) 보여 준다", async () => {
    await renderEditor("A :status[배포 대기]{.warning} B :status[배포 대기]{.warning} C :status[진행 중]{.info}");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("statusLozenge"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const dialog = await screen.findByRole("dialog", { name: "상태 편집" });
    const chips = within(within(dialog).getByRole("group", { name: "추천 상태" })).getAllByRole("button").map((b) => b.textContent);
    expect(chips[0]).toBe("배포 대기");
    expect(chips.filter((t) => t === "배포 대기")).toHaveLength(1);
    expect(chips.filter((t) => t === "진행 중")).toHaveLength(1);
  });

  it("ESC는 취소가 아니라 확정이다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("앞 :status[완료]{.success} 뒤");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("statusLozenge"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const input = within(await screen.findByRole("dialog", { name: "상태 편집" })).getByRole("textbox", { name: "상태 텍스트" });
    await user.clear(input);
    await user.type(input, "끝남{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(ref.current!.getMarkdown().trim()).toBe("앞 :status[끝남]{.success} 뒤");
  });

  it("텍스트를 비우고 확정하면 배지를 지운다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("앞 :status[완료]{.success} 뒤");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("statusLozenge"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const input = within(await screen.findByRole("dialog", { name: "상태 편집" })).getByRole("textbox", { name: "상태 텍스트" });
    await user.clear(input);
    await user.type(input, "{Enter}");
    await waitFor(() => expect(ref.current!.getMarkdown()).not.toContain(":status"));
  });

  it("배지를 누르면 팝오버가 열린다", async () => {
    await renderEditor("상태 :status[보류]{.neutral}");
    // click만 보낸다 — mousedown은 ProseMirror의 posAtCoords(jsdom에 elementFromPoint 없음)로 간다
    fireEvent.click(await screen.findByText("보류"));
    expect(await screen.findByRole("dialog", { name: "상태 편집" })).toBeInTheDocument();
  });
});

describe("패널 플로팅 툴바", () => {
  it("커서가 패널 안이면 종류 전환 툴바가 뜨고, 누르면 마커가 바뀐다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("> [!NOTE] 내용");
    act(() => {
      editorRegistry.current!.chain().focus().setTextSelection(12).run();
    });
    const toolbar = await screen.findByRole("toolbar", { name: "패널 편집" });
    expect(within(toolbar).getByRole("button", { name: "정보 패널로 전환" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(toolbar).getByRole("button", { name: "성공 패널로 전환" }));
    expect(ref.current!.getMarkdown().trim()).toBe("> \\[!TIP\\] 내용");
  });

  it("패널 해제는 마커를 지우고 일반 문단으로 돌린다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("> [!WARNING] 첫 줄\n>\n> 둘째 문단");
    act(() => {
      editorRegistry.current!.chain().focus().setTextSelection(14).run();
    });
    await user.click(within(await screen.findByRole("toolbar", { name: "패널 편집" })).getByRole("button", { name: "패널 해제" }));
    expect(ref.current!.getMarkdown().trim()).toBe("첫 줄\n\n둘째 문단");
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "패널 편집" })).not.toBeInTheDocument());
  });

  it("패널 밖이면 툴바가 없다", async () => {
    await renderEditor("일반 문단\n\n> 인용");
    act(() => {
      editorRegistry.current!.chain().focus().setTextSelection(2).run();
    });
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "패널 편집" })).not.toBeInTheDocument());
  });
});

describe("수식 설정 — 저장 문법을 깨는 입력(Codex P2)", () => {
  it("$$를 입력하면 필드 아래 오류를 보이고 노드에 반영하지 않는다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("$$ a $$");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const dialog = await screen.findByRole("dialog", { name: "수식 설정" });
    const field = within(dialog).getByRole("textbox", { name: "LaTeX" });
    await user.type(field, " $$ b");
    expect(await within(dialog).findByText(/수식 안에는 \$\$를 쓸 수 없습니다/)).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(ref.current!.getMarkdown().trim()).toBe("$$ a $$");
  });

  it("줄바꿈은 공백으로 접혀 한 줄로 저장된다", async () => {
    const user = userEvent.setup();
    const { ref } = await renderEditor("$$ a $$");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const dialog = await screen.findByRole("dialog", { name: "수식 설정" });
    await user.type(within(dialog).getByRole("textbox", { name: "LaTeX" }), "{Enter}+ b");
    await waitFor(() => expect(ref.current!.getMarkdown().trim()).toBe("$$ a + b $$"));
  });
});

describe("리뷰 반영 — 차단 중 복제 숨김(M3)·IME 가드(M4)", () => {
  it("삽입이 막힌 동안 툴바에 복제 버튼이 없다(편집·삭제는 그대로)", async () => {
    const { setMacroInsertionBlocked } = await import("../extensions/macroBlock");
    await renderEditor("::recently-updated{limit=3}");
    act(() => {
      setMacroInsertionBlocked(editorRegistry.current!, true);
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
    });
    const toolbar = await screen.findByRole("toolbar", { name: "최근 업데이트 매크로" });
    expect(within(toolbar).queryByRole("button", { name: "복제" })).not.toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "편집" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "삭제" })).toBeInTheDocument();
  });

  it("상태 피커에서 한글 조합 중 Enter는 확정하지 않는다", async () => {
    await renderEditor("앞 :status[완료]{.success} 뒤");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("statusLozenge"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const dialog = await screen.findByRole("dialog", { name: "상태 편집" });
    const input = within(dialog).getByRole("textbox", { name: "상태 텍스트" });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.getByRole("dialog", { name: "상태 편집" })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("매크로 설정에서 한글 조합 중 Enter는 닫지 않는다", async () => {
    await renderEditor("::pages-by-label[a]");
    act(() => {
      editorRegistry.current!.commands.setNodeSelection(nodePos("macroBlock"));
      editorRegistry.current!.commands.openMacroConfig();
    });
    const dialog = await screen.findByRole("dialog", { name: "라벨별 문서 목록 설정" });
    const input = within(dialog).getByRole("textbox", { name: "라벨" });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.getByRole("dialog", { name: "라벨별 문서 목록 설정" })).toBeInTheDocument();
  });
});
