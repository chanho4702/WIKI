import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import { __resetForTest, addComment, listComments } from "../features/wiki/store/wikiStore";
import { createSeedData } from "../mock/seed";

/**
 * 댓글 리치화(WIKI-4) — 입력칸의 @멘션 자동완성(저장 문법 `[@이름](user:id)`)·간단 서식,
 * 보기는 MarkdownView(raw HTML 없음), 인라인 댓글의 수정·삭제.
 */
beforeEach(() => {
  localStorage.clear();
  __resetForTest();
  localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
});

async function openComposer() {
  const user = userEvent.setup();
  renderApp("/spaces/sp1/pages/pg1");
  const field = await screen.findByRole("textbox", { name: "코멘트 작성" });
  await user.click(field);
  return { user, field };
}

describe("하단 댓글 입력", () => {
  it("@를 치면 사람 후보가 뜨고, 고르면 멘션 문법으로 저장된다", async () => {
    const { user, field } = await openComposer();
    await user.type(field, "확인 부탁 @이서");

    const list = await screen.findByRole("listbox", { name: "멘션할 사람" });
    expect(within(list).getByRole("option", { name: "이서연" })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(field).toHaveValue("확인 부탁 [@이서연](user:u2) ");
    expect(screen.queryByRole("listbox", { name: "멘션할 사람" })).not.toBeInTheDocument();

    await user.type(field, "드립니다");
    await user.click(screen.getByRole("button", { name: "코멘트 남기기" }));
    await waitFor(async () => {
      const bodies = (await listComments("pg1")).map((c) => c.body);
      expect(bodies).toContain("확인 부탁 [@이서연](user:u2) 드립니다");
    });
  });

  it("목록이 열려 있을 때 Esc는 목록만 닫고, 이메일 같은 @는 후보를 띄우지 않는다", async () => {
    const { user, field } = await openComposer();
    await user.type(field, "@이");
    await screen.findByRole("listbox", { name: "멘션할 사람" });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox", { name: "멘션할 사람" })).not.toBeInTheDocument();
    expect(field).toHaveValue("@이");

    await user.clear(field);
    await user.type(field, "me@이");
    expect(screen.queryByRole("listbox", { name: "멘션할 사람" })).not.toBeInTheDocument();
  });

  it("서식 버튼은 선택한 글자를 마크다운으로 감싼다", async () => {
    const { user, field } = await openComposer();
    await user.type(field, "중요");
    (field as HTMLTextAreaElement).setSelectionRange(0, 2);
    await user.click(screen.getByRole("button", { name: "굵게" }));
    expect(field).toHaveValue("**중요**");
    await user.click(screen.getByRole("button", { name: "글머리 기호 목록" }));
    expect(field).toHaveValue("- **중요**");
  });

  it("댓글 본문은 마크다운으로 그리고 raw HTML은 그리지 않는다", async () => {
    await addComment("pg1", "**굵게** 와 `코드`\n\n- 항목\n\n<img src=x onerror=alert(1)>");
    renderApp("/spaces/sp1/pages/pg1");

    const strong = await screen.findByText("굵게", { selector: "strong" });
    const body = strong.closest<HTMLElement>("[data-testid='comment-body']")!;
    expect(within(body).getByText("굵게").tagName).toBe("STRONG");
    expect(within(body).getByText("코드").tagName).toBe("CODE");
    expect(within(body).getByRole("listitem")).toHaveTextContent("항목");
    expect(body.querySelector("img")).toBeNull();
  });
});

describe("인라인 댓글 수정·삭제", () => {
  async function openThread(body = "이 문장 확인 부탁") {
    const thread = await addComment("pg1", body, null, { quote: "시작 순서", occurrence: 0 });
    const user = userEvent.setup();
    renderApp("/spaces/sp1/pages/pg1");
    await user.click(await screen.findByRole("button", { name: /본문 댓글 보기: 시작 순서/ }));
    const box = await screen.findByRole("complementary", { name: "본문 댓글" });
    return { user, box, thread };
  }

  it("내 댓글은 고칠 수 있고, 고친 본문이 저장·표시된다", async () => {
    const { user, box, thread } = await openThread();
    await user.click(await within(box).findByRole("button", { name: "댓글 수정" }));
    const field = within(box).getByRole("textbox", { name: "댓글 수정" });
    await user.clear(field);
    await user.type(field, "고친 **문장**");
    await user.click(within(box).getByRole("button", { name: "저장" }));

    expect(await within(box).findByText("문장")).toBeInTheDocument();
    await waitFor(async () => {
      expect((await listComments("pg1")).find((c) => c.id === thread.id)?.body).toBe("고친 **문장**");
    });
  });

  it("스레드 첫 댓글을 지우면 확인을 묻고, 지우면 상자가 닫히고 하이라이트가 사라진다", async () => {
    const { user, box, thread } = await openThread();
    await user.click(await within(box).findByRole("button", { name: "댓글 삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "댓글 삭제" });
    expect(dialog).toHaveTextContent("답글도 함께 삭제됩니다");
    await user.click(within(dialog).getByRole("button", { name: "삭제" }));

    await waitFor(() => expect(screen.queryByRole("complementary", { name: "본문 댓글" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /본문 댓글 보기: 시작 순서/ })).not.toBeInTheDocument();
    expect((await listComments("pg1")).some((c) => c.id === thread.id)).toBe(false);
  });

  it("남의 댓글에는 수정·삭제 버튼이 없다", async () => {
    const seed = createSeedData();
    seed.comments.push({
      id: "c-other",
      pageId: "pg1",
      parentId: null,
      authorId: "u2",
      body: "남의 의견",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: null,
      anchorType: "inline",
      anchorQuote: "시작 순서",
      anchorOccurrence: 0,
    });
    localStorage.setItem("wiki.v1", JSON.stringify(seed));
    __resetForTest();
    const user = userEvent.setup();
    renderApp("/spaces/sp1/pages/pg1");
    await user.click(await screen.findByRole("button", { name: /본문 댓글 보기: 시작 순서/ }));
    const box = await screen.findByRole("complementary", { name: "본문 댓글" });
    expect(await within(box).findByText("남의 의견")).toBeInTheDocument();
    expect(within(box).queryByRole("button", { name: "댓글 수정" })).not.toBeInTheDocument();
    expect(within(box).queryByRole("button", { name: "댓글 삭제" })).not.toBeInTheDocument();
  });
});
