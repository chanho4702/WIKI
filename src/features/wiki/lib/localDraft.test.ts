import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_DRAFT_TTL_MS,
  MAX_CHARS,
  MAX_ENTRIES,
  clearLocalDraft,
  localDraftKey,
  readLocalDraft,
  saveLocalDraft,
} from "./localDraft";

/** 로컬 복구본(WIKI-4) — 문서별 키, 만료, 상한, 크기 제한. */
beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("localDraft", () => {
  it("문서별로 담고 읽고 지운다 — 새 문서는 스페이스·부모·프리필 제목으로 구분", () => {
    expect(localDraftKey({ userId: "7", spaceId: "sp1", pageId: "pg1" })).toBe("u:7:page:pg1");
    expect(localDraftKey({ userId: "7", spaceId: "sp1", parentId: null, title: "새 글" })).toBe("u:7:new:sp1:root:새 글");
    // 계정이 다르면 같은 문서라도 다른 칸이다
    expect(localDraftKey({ userId: "8", spaceId: "sp1", pageId: "pg1" })).not.toBe(localDraftKey({ userId: "7", spaceId: "sp1", pageId: "pg1" }));
    expect(saveLocalDraft("page:pg1", { title: "제목", body: "본문", baseVersion: 3 }, 1000)).toBe("saved");
    expect(readLocalDraft("page:pg1", 2000)).toEqual({
      title: "제목", body: "본문", baseVersion: 3, savedAt: new Date(1000).toISOString(),
    });
    clearLocalDraft("page:pg1");
    expect(readLocalDraft("page:pg1")).toBeNull();
  });

  it("만료된 복구본은 읽을 때 버린다", () => {
    saveLocalDraft("page:pg1", { title: "t", body: "b", baseVersion: 1 }, 0);
    expect(readLocalDraft("page:pg1", LOCAL_DRAFT_TTL_MS + 1)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("상한을 넘으면 오래된 것부터 버리고 지금 쓰는 것은 남긴다", () => {
    for (let i = 0; i < MAX_ENTRIES + 3; i++) {
      saveLocalDraft(`page:p${i}`, { title: `t${i}`, body: "", baseVersion: 1 }, 1000 + i);
    }
    expect(localStorage.length).toBe(MAX_ENTRIES);
    expect(readLocalDraft("page:p0", 5000)).toBeNull();
    expect(readLocalDraft(`page:p${MAX_ENTRIES + 2}`, 5000)).not.toBeNull();
  });

  it("너무 큰 문서는 담지 않고 예전 복구본도 지운다(옛 내용으로 되돌리지 않게)", () => {
    saveLocalDraft("page:pg1", { title: "t", body: "옛", baseVersion: 1 });
    expect(saveLocalDraft("page:pg1", { title: "t", body: "x".repeat(MAX_CHARS), baseVersion: 1 })).toBe("too-large");
    expect(readLocalDraft("page:pg1")).toBeNull();
  });

  it("손상된 값은 무시한다", () => {
    localStorage.setItem("wiki.localDraft.v1:page:pg1", "{깨짐");
    expect(readLocalDraft("page:pg1")).toBeNull();
  });

  it("용량 초과면 만료된 복구본만 비우고 다시 시도한다 — 살아 있는 남의 복구본은 지우지 않는다", () => {
    const now = LOCAL_DRAFT_TTL_MS * 3;
    saveLocalDraft("page:old", { title: "만료", body: "", baseVersion: 1 }, 0);
    saveLocalDraft("page:fresh", { title: "살아 있음", body: "", baseVersion: 1 }, now - 1000);
    const original = Storage.prototype.setItem;
    let failures = 1;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.endsWith("page:new") && failures-- > 0) throw new DOMException("full", "QuotaExceededError");
      return original.call(this, k, v);
    });
    expect(saveLocalDraft("page:new", { title: "새", body: "", baseVersion: 1 }, now)).toBe("saved");
    expect(localStorage.getItem("wiki.localDraft.v1:page:old")).toBeNull();
    expect(readLocalDraft("page:fresh", now)).not.toBeNull();
  });

  it("다시 시도해도 자리가 없으면 실패로 알리고 다른 복구본은 그대로 둔다", () => {
    saveLocalDraft("page:fresh", { title: "살아 있음", body: "", baseVersion: 1 }, 1000);
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.endsWith("page:new")) throw new DOMException("full", "QuotaExceededError");
      return original.call(this, k, v);
    });
    expect(saveLocalDraft("page:new", { title: "새", body: "", baseVersion: 1 }, 2000)).toBe("failed");
    expect(readLocalDraft("page:fresh", 2000)).not.toBeNull();
  });
});
