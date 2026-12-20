import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import { __resetForTest, createPage, getPage, updatePage } from "../features/wiki/store/wikiStore";
import { DRAFT_TITLE } from "../features/wiki/lib/useCreateContent";
import { editorRegistry } from "../features/wiki/editor/editorTestRegistry";
import { readLocalDraft, saveLocalDraft } from "../features/wiki/lib/localDraft";

/**
 * 로컬 복구본(WIKI-4) — 공동 편집이 꺼진 설치(테스트 기본)에서 입력 중인 제목·본문을 브라우저에 디바운스 저장하고,
 * 다시 들어오면 "저장 안 된 변경 복구"를 제안한다. 서버가 그 뒤 바뀌었으면 경고·비교하고, 저장은 충돌 화면을 거친다.
 */
/** 목업 로그인 사용자(u1)의 pg2 복구본 칸 — 복구본은 계정별이다 */
const KEY = "u:u1:page:pg2";

async function openEditor(pageId = "pg2") {
  renderApp(`/spaces/sp1/pages/${pageId}/edit`);
  await waitFor(() => expect(editorRegistry.current).toBeTruthy());
  return screen.getByPlaceholderText("제목 없음");
}

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
  editorRegistry.current = null;
});

describe("로컬 복구본", () => {
  it("입력이 멈추면 이 브라우저에 임시 저장하고, 탭을 다시 열면 복구를 제안한다", async () => {
    const user = userEvent.setup();
    const title = await openEditor();
    await user.clear(title);
    await user.type(title, "팀 규칙 고침");
    editorRegistry.current!.commands.setContent("## 복구할 본문", true);

    expect(await screen.findByText("이 브라우저에 임시 저장됨", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(readLocalDraft(KEY)).toMatchObject({ title: "팀 규칙 고침", baseVersion: 1 });
    expect(readLocalDraft(KEY)!.body).toContain("복구할 본문");

    // 탭이 닫힌 것처럼 화면을 내리고 다시 연다
    cleanup();
    editorRegistry.current = null;
    await openEditor();
    expect(await screen.findByText(/이 브라우저에 저장하지 않은 변경이 남아 있습니다/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "변경 복구" }));

    await waitFor(() => expect(screen.getByPlaceholderText("제목 없음")).toHaveValue("팀 규칙 고침"));
    await waitFor(() => expect(editorRegistry.current?.getText()).toContain("복구할 본문"));
    expect(screen.getByText("저장되지 않은 변경")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "업데이트" }));
    await waitFor(async () => expect((await getPage("pg2"))!.body).toContain("복구할 본문"));
    expect(readLocalDraft(KEY)).toBeNull();
  });

  it("버리기를 고르면 복구본을 지우고 서버본으로 편집한다", async () => {
    const user = userEvent.setup();
    const server = (await getPage("pg2"))!;
    saveLocalDraft(KEY, { title: "버릴 제목", body: "버릴 본문", baseVersion: server.version });
    await openEditor();

    await user.click(await screen.findByRole("button", { name: "버리기" }));
    expect(screen.queryByText(/저장하지 않은 변경이 남아 있습니다/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("제목 없음")).toHaveValue(server.title);
    expect(readLocalDraft(KEY)).toBeNull();
  });

  it("서버본과 같은 복구본은 묻지 않고 지운다", async () => {
    const server = (await getPage("pg2"))!;
    saveLocalDraft(KEY, { title: server.title, body: server.body, baseVersion: server.version });
    await openEditor();
    expect(screen.queryByText(/저장하지 않은 변경이 남아 있습니다/)).not.toBeInTheDocument();
    expect(readLocalDraft(KEY)).toBeNull();
  });

  it("그 뒤 서버에 새 버전이 있으면 경고·비교를 열고, 복구해 저장하면 충돌 화면으로 간다", async () => {
    const user = userEvent.setup();
    const server = (await getPage("pg2"))!;
    saveLocalDraft(KEY, { title: server.title, body: "내 복구 본문", baseVersion: server.version });
    const newer = await updatePage("pg2", { body: "다른 사람이 고친 본문" }, { expectedVersion: server.version });
    await openEditor();

    const banner = await screen.findByText(new RegExp(`서버에 새 버전\\(v${newer.version}\\)이 저장되었습니다`));
    expect(banner).toBeInTheDocument();
    const diff = screen.getByLabelText("서버본과 복구본 비교");
    expect(within(diff).getByText(/다른 사람이 고친 본문/)).toBeInTheDocument();
    expect(within(diff).getByText(/내 복구 본문/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "변경 복구" }));
    await waitFor(() => expect(editorRegistry.current?.getText()).toContain("내 복구 본문"));
    await user.click(screen.getByRole("button", { name: "업데이트" }));

    expect(await screen.findByText("저장하지 않았습니다")).toBeInTheDocument();
    expect((await getPage("pg2"))!.body).toBe("다른 사람이 고친 본문");
  });

  it("닫기로 편집을 버리면 복구본도 남기지 않는다", async () => {
    const user = userEvent.setup();
    const title = await openEditor();
    await user.type(title, " 덧붙임");
    await screen.findByText("이 브라우저에 임시 저장됨", {}, { timeout: 3000 });

    await user.click(screen.getByRole("button", { name: "닫기" }));
    const dialog = await screen.findByRole("dialog", { name: "저장하지 않은 변경이 있습니다" });
    await user.click(within(dialog).getByRole("button", { name: "나가기" }));
    await waitFor(() => expect(screen.queryByPlaceholderText("제목 없음")).not.toBeInTheDocument());
    expect(readLocalDraft(KEY)).toBeNull();
  });

  it("다른 계정의 복구본은 제안하지 않는다(같은 브라우저를 쓰는 다른 사용자)", async () => {
    saveLocalDraft("u:u2:page:pg2", { title: "남의 미게시 제목", body: "남의 본문", baseVersion: 1 });
    await openEditor();
    // 셸이 사용자를 읽을 때까지 기다린 뒤에도 배너가 없어야 한다
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByText(/저장하지 않은 변경이 남아 있습니다/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("제목 없음")).not.toHaveValue("남의 미게시 제목");
    expect(readLocalDraft("u:u2:page:pg2")).not.toBeNull();
  });

  it("복구 여부를 고르기 전에는 제목·본문·저장이 잠기고, 고르지 않고 닫아도 복구본이 남는다", async () => {
    const user = userEvent.setup();
    const server = (await getPage("pg2"))!;
    saveLocalDraft(KEY, { title: "미결 제목", body: "미결 본문", baseVersion: server.version });
    await openEditor();
    await screen.findByText(/저장하지 않은 변경이 남아 있습니다/);

    const title = screen.getByPlaceholderText("제목 없음");
    expect(title).toHaveAttribute("readonly");
    expect(editorRegistry.current!.isEditable).toBe(false);
    expect(screen.getByRole("button", { name: "업데이트" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByPlaceholderText("제목 없음")).not.toBeInTheDocument());
    expect(readLocalDraft(KEY)).toMatchObject({ title: "미결 제목" });
  });

  it("미결 복구본이 있는 빈 초안은 닫아도 지우지 않는다", async () => {
    const user = userEvent.setup();
    const draft = await createPage({ spaceId: "sp1", parentId: null, title: DRAFT_TITLE, body: "", status: "draft" });
    saveLocalDraft(`u:u1:page:${draft.id}`, { title: "잃으면 안 되는 제목", body: "", baseVersion: draft.version });
    renderApp(`/spaces/sp1/pages/${draft.id}/edit`);
    await screen.findByText(/저장하지 않은 변경이 남아 있습니다/);
    await user.click(screen.getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByPlaceholderText("제목 없음")).not.toBeInTheDocument());
    expect(await getPage(draft.id)).not.toBeNull();
  });

  it("제목만 복구해 저장하면 본문은 원문 그대로 보낸다(다시 직렬화하지 않음)", async () => {
    const user = userEvent.setup();
    const raw = "* 별표 목록\n* 둘째\n\n__밑줄 굵게__";
    const seeded = await updatePage("pg2", { body: raw }, { expectedVersion: (await getPage("pg2"))!.version });
    saveLocalDraft(KEY, { title: "제목만 바꿈", body: raw, baseVersion: seeded.version });
    await openEditor();
    await user.click(await screen.findByRole("button", { name: "변경 복구" }));
    await waitFor(() => expect(screen.getByPlaceholderText("제목 없음")).toHaveValue("제목만 바꿈"));
    await user.click(screen.getByRole("button", { name: "업데이트" }));
    await waitFor(async () => expect((await getPage("pg2"))!.title).toBe("제목만 바꿈"));
    expect((await getPage("pg2"))!.body).toBe(raw);
  });
});
