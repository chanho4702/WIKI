import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EDITOR_SCHEMA_VERSION,
  createCollaborationSession,
  hasLegacySchemaPeer,
} from "./session";
import type { CollaborationTicket } from "../../store/types";

/** 네트워크 없이 provider를 띄우기 위한 최소 WebSocket(session.reset.test.ts와 같은 방식). */
class FakeWebSocket {
  readyState = 0;
  binaryType = "arraybuffer";
  constructor(public readonly url: string) {}
  addEventListener() {}
  removeEventListener() {}
  send() {}
  close() {
    this.readyState = 3;
  }
}

function ticket(): CollaborationTicket {
  return {
    ticket: "t",
    room: "page:7",
    websocketPath: "/api/wiki/collaboration",
    expiresAt: "2026-09-30T10:00:00Z",
    pageVersion: 3,
  };
}

const user = (id: string) => ({ id, name: `사용자 ${id}`, color: "#0c66e4" });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeWebSocket);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("hasLegacySchemaPeer — 이전 스키마 편집기 참여자 판정(WIKI-1)", () => {
  it("나를 뺀 참여자 중 editorSchema가 없거나 낮으면 true", () => {
    expect(hasLegacySchemaPeer([
      { clientId: 1, user: user("a"), editorSchema: EDITOR_SCHEMA_VERSION },
      { clientId: 2, user: user("b") },
    ], 1)).toBe(true);
    expect(hasLegacySchemaPeer([
      { clientId: 1, user: user("a"), editorSchema: EDITOR_SCHEMA_VERSION },
      { clientId: 2, user: user("b"), editorSchema: 1 },
    ], 1)).toBe(true);
  });

  it("모두 같거나 높으면 false, 나 자신과 아직 자기소개 전(user 없음) 상태는 세지 않는다", () => {
    expect(hasLegacySchemaPeer([
      { clientId: 1 },
      { clientId: 2, user: user("b"), editorSchema: EDITOR_SCHEMA_VERSION },
      { clientId: 3, user: user("c"), editorSchema: EDITOR_SCHEMA_VERSION + 1 },
      { clientId: 4, editorSchema: 0 },
    ], 1)).toBe(false);
    expect(hasLegacySchemaPeer([{ clientId: 1, user: user("a") }], 1)).toBe(false);
  });

  it("문자열 등 숫자가 아닌 값은 이전 버전으로 본다(비신뢰 입력)", () => {
    expect(hasLegacySchemaPeer([{ clientId: 2, user: user("b"), editorSchema: "2" }], 1)).toBe(true);
  });
});

describe("createCollaborationSession — 스키마 버전 awareness", () => {
  function open(onLegacySchemaPeer = vi.fn()) {
    const session = createCollaborationSession({
      pageId: "7",
      user: { id: "u1", name: "김찬호" } as never,
      initialTicket: ticket(),
      issueTicket: async () => ticket(),
      onStatus: () => {},
      onParticipants: () => {},
      onError: () => {},
      onReset: () => {},
      onLegacySchemaPeer,
    });
    return { session, onLegacySchemaPeer };
  }

  it("내 awareness에 editorSchema를 게시한다", () => {
    const { session } = open();
    try {
      expect(session.provider.awareness?.getLocalState()?.editorSchema).toBe(EDITOR_SCHEMA_VERSION);
    } finally {
      session.destroy();
    }
  });

  it("원격 참여자가 버전 없이 들어오면 true, 나가면 false를 알린다", () => {
    const { session, onLegacySchemaPeer } = open();
    const awareness = session.provider.awareness!;
    try {
      awareness.states.set(999, { user: user("old") });
      awareness.emit("change", [{ added: [999], updated: [], removed: [] }, "remote"]);
      expect(onLegacySchemaPeer).toHaveBeenLastCalledWith(true);

      awareness.states.delete(999);
      awareness.emit("change", [{ added: [], updated: [], removed: [999] }, "remote"]);
      expect(onLegacySchemaPeer).toHaveBeenLastCalledWith(false);
    } finally {
      session.destroy();
    }
  });
});
