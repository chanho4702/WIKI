import { beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import { __resetForTest } from "../features/wiki/store/wikiStore";
import { editorRegistry } from "../features/wiki/editor/editorTestRegistry";

/**
 * ⌘K 빠른 검색·명령 팔레트(WIKI-4) — ALM 팔레트와 같은 모델(DS CommandPalette).
 * Ctrl+K로 열고 닫으며, 편집기 안에서는 열지 않는다(편집기 Mod-k = 링크).
 */
beforeEach(() => {
  localStorage.clear();
  __resetForTest();
  editorRegistry.current = null;
  document.documentElement.dataset.theme = "light";
});

const location = () => screen.getByTestId("location");

async function openPalette(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard("{Control>}k{/Control}");
  return screen.findByRole("dialog", { name: "빠른 검색" });
}

describe("명령 팔레트", () => {
  it("Ctrl+K로 열고, 최근 방문 문서와 명령이 보이며, 다시 누르거나 Esc면 닫힌다", async () => {
    const user = userEvent.setup();
    renderApp("/spaces/sp1/pages/pg1");
    await screen.findByRole("heading", { name: "시작하기" });

    const dialog = await openPalette(user);
    expect(await within(dialog).findByRole("option", { name: /시작하기/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: /새 문서/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: /다크 모드로 전환/ })).toBeInTheDocument();

    await user.keyboard("{Control>}k{/Control}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "빠른 검색" })).not.toBeInTheDocument());

    await openPalette(user);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "빠른 검색" })).not.toBeInTheDocument());
  });

  it("입력하면 문서 제목을 검색하고, 고르면 그 문서로 간다", async () => {
    const user = userEvent.setup();
    renderApp("/home");
    const dialog = await openPalette(user);
    await user.keyboard("팀 규칙");

    const hit = await within(dialog).findByRole("option", { name: /^팀 규칙/ }, { timeout: 3000 });
    await user.click(hit);
    await waitFor(() => expect(location()).toHaveTextContent(/\/spaces\/sp1\/pages\/pg2$/));
  });

  it("끝의 전체 검색은 검색 화면으로 검색어를 넘긴다", async () => {
    const user = userEvent.setup();
    renderApp("/home");
    const dialog = await openPalette(user);
    await user.keyboard("없는말");

    await user.click(await within(dialog).findByRole("option", { name: /"없는말" 전체 검색/ }));
    await waitFor(() => expect(location()).toHaveTextContent("/search?q=%EC%97%86%EB%8A%94%EB%A7%90"));
  });

  it("테마 전환·단축키 도움말 명령이 동작한다", async () => {
    const user = userEvent.setup();
    renderApp("/home");
    let dialog = await openPalette(user);
    await user.keyboard("다크");
    await user.click(await within(dialog).findByRole("option", { name: /다크 모드로 전환/ }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));

    dialog = await openPalette(user);
    await user.keyboard("단축키");
    await user.click(await within(dialog).findByRole("option", { name: /단축키 도움말/ }));
    // 도움말은 지연 로드라 처음엔 스켈레톤 모달이다 — 실제 내용이 뜰 때까지 화면 전체에서 기다린다
    expect(await screen.findByText("빠른 검색·명령 팔레트 열기/닫기 (편집기 밖)", {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it("편집기 안의 Ctrl+K는 팔레트를 열지 않는다(편집기 링크 단축키)", async () => {
    const user = userEvent.setup();
    renderApp("/spaces/sp1/pages/pg2/edit");
    await waitFor(() => expect(editorRegistry.current).toBeTruthy());
    editorRegistry.current!.commands.focus();
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("dialog", { name: "빠른 검색" })).not.toBeInTheDocument();
  });

  it("공개 문서(읽기 전용)에서는 쓰기·개인 화면 명령이 없다", async () => {
    const user = userEvent.setup();
    renderApp("/spaces/sp1/pages/pg1", { readOnly: true });
    await screen.findByRole("heading", { name: "시작하기" });
    const dialog = await openPalette(user);
    expect(await within(dialog).findByRole("option", { name: /스페이스 목록/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("option", { name: /새 문서/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("option", { name: /내 작업/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("option", { name: /알림 설정/ })).not.toBeInTheDocument();
  });

  it("검색어를 바꾸면 이전 검색어의 결과를 바로 내린다(응답 전 엉뚱한 문서 선택 방지)", async () => {
    const user = userEvent.setup();
    renderApp("/home");
    const dialog = await openPalette(user);
    await user.keyboard("팀 규칙");
    await within(dialog).findByRole("option", { name: /^팀 규칙/ }, { timeout: 3000 });

    await user.keyboard("x");
    // 디바운스(200ms)가 끝나기 전에도 이전 결과는 없어야 한다
    expect(within(dialog).queryByRole("option", { name: /^팀 규칙(?!x)/ })).not.toBeInTheDocument();
  });
});
