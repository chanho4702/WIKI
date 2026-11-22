import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import * as Y from "yjs";
import { renderApp } from "./testUtils";
import { __resetForTest } from "../features/wiki/store/wikiStore";
import { editorRegistry } from "../features/wiki/editor/editorTestRegistry";
import { buildCollaborationExtensions } from "../features/wiki/editor/extensions/collaboration";
import { isMacroInsertionBlocked } from "../features/wiki/editor/extensions/macroBlock";
import type { CollaborationBinding } from "../features/wiki/editor/collaboration/session";

/**
 * 공동 편집 방에 이전 스키마 편집기 참여자가 섞였을 때(WIKI-1) — 방을 리셋하지 않고 감지해 경고한다.
 * 세션 훅은 모킹한다(awareness 판정은 session.schema.test.ts·useCollaborationSession.test.ts가 고정).
 */
const collaborationMock = vi.hoisted(() => ({
  useCollaborationSession: vi.fn(),
}));

vi.mock("../features/wiki/editor/collaboration/useCollaborationSession", () => ({
  COLLABORATION_ENABLED: true,
  useCollaborationSession: collaborationMock.useCollaborationSession,
}));

function binding(document: Y.Doc): CollaborationBinding {
  return {
    document,
    provider: null as unknown as CollaborationBinding["provider"],
    extensions: buildCollaborationExtensions({ document }),
    title: document.getText("title"),
    snapshot: () => Y.encodeStateAsUpdate(document),
  };
}

const BANNER = /다른 참여자가 이전 버전 편집기를 쓰고 있습니다/;

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
  editorRegistry.current = null;
  collaborationMock.useCollaborationSession.mockReset();
});

describe("공동 편집 — 이전 스키마 편집기 참여자 경고", () => {
  it("참여자가 있으면 경고 배너를 띄우고 새 매크로 삽입을 막으며, 사라지면 배너와 차단을 걷는다", async () => {
    const document = new Y.Doc();
    document.getText("title").insert(0, "시작하기");
    const live = binding(document);
    const state = {
      status: "synced",
      participants: [],
      error: null,
      binding: live,
      generation: 4,
      basePageVersion: 1,
      localCopy: null,
      staleCause: null,
      hasLegacySchemaPeer: true,
      retry: vi.fn(),
      restart: vi.fn(),
    };
    collaborationMock.useCollaborationSession.mockReturnValue(state);

    const view = renderApp("/spaces/sp1/pages/pg1/edit");
    await waitFor(() => expect(editorRegistry.current).toBeTruthy());

    expect(await screen.findByText(BANNER)).toBeInTheDocument();
    await waitFor(() => expect(isMacroInsertionBlocked(editorRegistry.current!)).toBe(true));
    expect(editorRegistry.current!.chain().focus("end").insertMacro("toc").run()).toBe(false);
    // 요소 브라우저에서도 매크로·상태 항목이 빠진다(골라도 아무 일 없는 항목을 두지 않는다)
    // focus("end")가 다음 프레임에 에디터로 포커스를 되돌린다 — 그 뒤에 열어야 팝오버가 포커스 이탈로 닫히지 않는다
    await new Promise((resolve) => setTimeout(resolve, 50));
    fireEvent.click(screen.getByRole("button", { name: "요소 삽입" }));
    const menu = await screen.findByRole("listbox", { name: "요소 삽입 메뉴" });
    const names = within(menu).getAllByRole("option").map((o) => o.getAttribute("aria-label"));
    expect(names).toContain("제목 1");
    expect(names).not.toContain("목차");
    expect(names).not.toContain("상태");
    fireEvent.keyDown(within(menu).getAllByRole("option")[0], { key: "Escape" });

    collaborationMock.useCollaborationSession.mockReturnValue({ ...state, hasLegacySchemaPeer: false });
    // 훅 반환이 바뀐 것을 화면에 반영시킨다 — 페이지를 다시 렌더시키는 입력(제목 한 글자)으로 훅을 다시 부른다
    fireEvent.change(screen.getByRole("textbox", { name: "페이지 제목" }), { target: { value: "시작하기!" } });
    await waitFor(() => expect(screen.queryByText(BANNER)).not.toBeInTheDocument());
    await waitFor(() => expect(isMacroInsertionBlocked(editorRegistry.current!)).toBe(false));

    view.unmount();
    document.destroy();
  });

  it("모두 같은 버전이면 배너가 없다", async () => {
    const document = new Y.Doc();
    document.getText("title").insert(0, "시작하기");
    collaborationMock.useCollaborationSession.mockReturnValue({
      status: "synced",
      participants: [],
      error: null,
      binding: binding(document),
      generation: 4,
      basePageVersion: 1,
      localCopy: null,
      staleCause: null,
      hasLegacySchemaPeer: false,
      retry: vi.fn(),
      restart: vi.fn(),
    });

    const view = renderApp("/spaces/sp1/pages/pg1/edit");
    await waitFor(() => expect(editorRegistry.current).toBeTruthy());
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
    expect(isMacroInsertionBlocked(editorRegistry.current!)).toBe(false);

    view.unmount();
    document.destroy();
  });
});
