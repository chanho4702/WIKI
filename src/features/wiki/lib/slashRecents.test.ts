import { beforeEach, describe, expect, it } from "vitest";
import { SLASH_RECENTS_LIMIT, loadSlashRecents, recordSlashRecent } from "./slashRecents";

describe("slashRecents — 슬래시 메뉴 최근 사용", () => {
  beforeEach(() => localStorage.clear());

  it("방금 고른 항목이 맨 앞, 중복은 한 번만", () => {
    recordSlashRecent("h1");
    recordSlashRecent("table");
    recordSlashRecent("h1");
    expect(loadSlashRecents()).toEqual(["h1", "table"]);
  });

  it("최대 개수를 넘으면 오래된 것부터 뺀다", () => {
    ["a", "b", "c", "d", "e", "f"].forEach(recordSlashRecent);
    expect(loadSlashRecents()).toHaveLength(SLASH_RECENTS_LIMIT);
    expect(loadSlashRecents()[0]).toBe("f");
    expect(loadSlashRecents()).not.toContain("a");
  });

  it("손상된 저장값은 빈 목록으로 읽는다", () => {
    localStorage.setItem("wiki.ui.slashRecents", "{not json");
    expect(loadSlashRecents()).toEqual([]);
    localStorage.setItem("wiki.ui.slashRecents", JSON.stringify([1, "toc", null]));
    expect(loadSlashRecents()).toEqual(["toc"]);
  });
});
