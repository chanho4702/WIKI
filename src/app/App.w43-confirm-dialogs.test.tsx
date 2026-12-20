import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider } from "react-router";
import { ToastProvider } from "@chanho/react";
import userEvent from "@testing-library/user-event";
import { createTestRouter, renderApp } from "./testUtils";
import { chooseOption } from "./selectTestUtils";
import * as store from "../features/wiki/store/wikiStore";
import { MoveImpactError } from "../features/wiki/store/types";

/*
 * WIKI-4 C — 되돌릴 수 없거나 접근 범위를 바꾸는 동작은 브라우저 기본 confirm이 아니라 DS 확인
 * 대화상자로 묻는다(휴지통은 w21-trash). 기본 confirm은 한 번도 불리지 않아야 한다.
 */

beforeEach(() => {
  localStorage.clear();
  store.__resetForTest();
});
afterEach(() => vi.restoreAllMocks());

describe("첨부 삭제 확인", () => {
  it("본문에서 쓰는 첨부를 지우려 하면 깨진다는 경고와 함께 묻고, 취소하면 남는다", async () => {
    const user = userEvent.setup();
    const nativeConfirm = vi.spyOn(window, "confirm");
    const file = await store.uploadAttachment("pg2", new File([new Uint8Array(8)], "규정.pdf", { type: "application/pdf" }));
    const page = (await store.getPage("pg2"))!;
    await store.updatePage("pg2", { body: `${page.body}\n\n[규정.pdf](/api/wiki/attachments/${file.id})` });

    renderApp("/spaces/sp1/pages/pg2");
    const section = await screen.findByRole("region", { name: "첨부파일" });
    await user.click(await within(section).findByRole("button", { name: "규정.pdf 삭제" }));

    const dialog = await screen.findByRole("dialog", { name: '"규정.pdf"을(를) 삭제할까요?' });
    expect(dialog).toHaveTextContent("본문에서 사용 중인 첨부입니다");
    await user.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await store.listAttachments("pg2")).toHaveLength(1);
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("확인하면 지운다", async () => {
    const user = userEvent.setup();
    await store.uploadAttachment("pg2", new File([new Uint8Array(8)], "메모.txt", { type: "text/plain" }));

    renderApp("/spaces/sp1/pages/pg2");
    const section = await screen.findByRole("region", { name: "첨부파일" });
    await user.click(await within(section).findByRole("button", { name: "메모.txt 삭제" }));

    const dialog = await screen.findByRole("dialog", { name: '"메모.txt"을(를) 삭제할까요?' });
    expect(dialog).not.toHaveTextContent("본문에서 사용 중인 첨부입니다");
    await user.click(within(dialog).getByRole("button", { name: "삭제" }));

    await waitFor(async () => expect(await store.listAttachments("pg2")).toHaveLength(0));
  });
});

describe("이동 영향 확인(W18)", () => {
  function impact() {
    return new MoveImpactError("보기 제한이 새로 적용됩니다", [
      { pageId: "pg1", pageTitle: "시작하기", principals: [{ type: "user", id: "u1" }] },
    ]);
  }

  async function openMoveDialog(user: ReturnType<typeof userEvent.setup>) {
    renderApp("/spaces/sp1/pages/pg2");
    await screen.findByRole("heading", { level: 1, name: "팀 규칙" });
    await user.click(await screen.findByRole("button", { name: "더 보기" }));
    await user.click(await screen.findByRole("menuitem", { name: "이동…" }));
    const dialog = await screen.findByRole("dialog", { name: "페이지 이동" });
    await chooseOption(user, await within(dialog).findByRole("combobox", { name: "대상 위치" }), "시작하기");
    await user.click(within(dialog).getByRole("button", { name: "이동" }));
  }

  it("새 보기 제한이 생기면 확인 대화상자로 묻고, 확인하면 confirmImpact로 다시 옮긴다", async () => {
    const user = userEvent.setup();
    const nativeConfirm = vi.spyOn(window, "confirm");
    const move = vi.spyOn(store, "movePage").mockRejectedValueOnce(impact()); // 두 번째 호출은 실제 목업 이동

    await openMoveDialog(user);

    const confirm = await screen.findByRole("dialog", { name: "\"팀 규칙\" 이동 — 보기 제한이 새로 적용됩니다" });
    expect(confirm).toHaveTextContent('상위 "시작하기"의 보기 제한이 새로 적용되어');
    await user.click(within(confirm).getByRole("button", { name: "이동" }));

    expect(await screen.findByText("페이지를 이동했습니다")).toBeInTheDocument();
    expect(move).toHaveBeenCalledTimes(2);
    expect(move.mock.calls[1][1]).toMatchObject({ parentId: "pg1", confirmImpact: true });
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("영향 확인을 취소하면 옮기지 않고 이동 대화상자는 열어 둔다", async () => {
    const user = userEvent.setup();
    const move = vi.spyOn(store, "movePage").mockRejectedValueOnce(impact());

    await openMoveDialog(user);

    const confirm = await screen.findByRole("dialog", { name: "\"팀 규칙\" 이동 — 보기 제한이 새로 적용됩니다" });
    await user.click(within(confirm).getByRole("button", { name: "취소" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "\"팀 규칙\" 이동 — 보기 제한이 새로 적용됩니다" })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("dialog", { name: "페이지 이동" })).toBeInTheDocument();
    expect(move).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("페이지를 이동했습니다")).not.toBeInTheDocument();
  });
});

describe("확인 대기 중 대상 변경(Codex P1)", () => {
  it("휴지통 비우기 확인이 떠 있는 채 다른 스페이스 휴지통으로 가면 확인이 닫히고 옛 스페이스를 비우지 않는다", async () => {
    const user = userEvent.setup();
    await store.deletePage("pg2");
    const other = await store.createSpace({ key: "OPS", name: "운영" });
    const empty = vi.spyOn(store, "emptyTrash");
    const router = createTestRouter("/spaces/sp1/trash");
    render(
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "휴지통 비우기" }));
    expect(await screen.findByRole("dialog", { name: "휴지통의 1개 항목을 영구 삭제할까요?" })).toBeInTheDocument();

    await act(async () => {
      await router.navigate(`/spaces/${other.id}/trash`);
    });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByRole("heading", { name: "휴지통이 비어 있습니다" })).toBeInTheDocument();
    expect(empty).not.toHaveBeenCalled();
    expect(await store.listTrash("sp1")).toHaveLength(1);
  });
});
