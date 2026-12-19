import { describe, expect, it } from "vitest";
import { toClientId, toBackendId, mapSpace, mapPage, mapPageTree, extractError } from "./mapping";

describe("id 변환", () => {
  it("Long↔string 왕복", () => {
    expect(toClientId(42)).toBe("42");
    expect(toBackendId("42")).toBe(42);
  });
  it("숫자가 아닌 id는 거부", () => {
    expect(() => toBackendId("abc")).toThrow();
  });
});

describe("mapSpace", () => {
  it("id를 string으로, description null은 undefined로 정규화", () => {
    const s = mapSpace({ id: 7, key: "DEV", name: "개발", description: null });
    expect(s).toMatchObject({ id: "7", key: "DEV", name: "개발", description: undefined, createdAt: "" });
  });
  it("createdAt을 주면 그대로 싣는다(WIKI-4), null은 빈 문자열", () => {
    expect(mapSpace({ id: 7, key: "DEV", name: "개발", createdAt: "2026-12-01T09:00:00Z" }).createdAt).toBe(
      "2026-12-01T09:00:00Z",
    );
    expect(mapSpace({ id: 7, key: "DEV", name: "개발", createdAt: null }).createdAt).toBe("");
  });
});

describe("mapPage", () => {
  it("content→body, id/spaceId/parentId를 string으로, version 유지", () => {
    const p = mapPage({ id: 1, spaceId: 2, parentId: null, title: "T", content: "본문", version: 3 });
    // canEdit은 단건 GET에서만 온다 — 없으면 null(모름)
    expect(p.canEdit).toBeNull();
    expect(mapPage({ id: 1, spaceId: 2, parentId: null, title: "T", content: "", version: 1, canEdit: false }).canEdit).toBe(false);
    expect(p).toMatchObject({ id: "1", spaceId: "2", parentId: null, title: "T", body: "본문", version: 3 });
  });
  it("메타(createdBy·updatedBy·createdAt·updatedAt)를 매핑한다 — 사용자 id는 string으로(WIKI-4)", () => {
    const p = mapPage({
      id: 1, spaceId: 2, parentId: null, title: "T", content: "", version: 2,
      createdBy: 7, updatedBy: 9, createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-02T10:30:00Z",
    });
    expect(p).toMatchObject({
      createdBy: "7", updatedBy: "9", createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-02T10:30:00Z",
    });
  });
  it("메타를 안 보내는 구버전 응답·null 작성자는 빈 값으로 접는다(하위 호환)", () => {
    const old = mapPage({ id: 1, spaceId: 2, parentId: null, title: "T", content: "", version: 1 });
    expect(old).toMatchObject({ createdBy: "", updatedBy: "", createdAt: "", updatedAt: "" });
    const nulls = mapPage({
      id: 1, spaceId: 2, parentId: null, title: "T", content: "", version: 1,
      createdBy: null, updatedBy: null, createdAt: null, updatedAt: null,
    });
    expect(nulls).toMatchObject({ createdBy: "", updatedBy: "", createdAt: "", updatedAt: "" });
  });
});

describe("mapPageTree", () => {
  it("flat 트리 항목을 position 없이 순서대로 매핑(index+1을 position으로)", () => {
    const rows = [{ id: 1, parentId: null, title: "A" }, { id: 2, parentId: 1, title: "B" }];
    const pages = mapPageTree(rows);
    expect(pages[0]).toMatchObject({ id: "1", parentId: null, title: "A", position: 1 });
    expect(pages[1]).toMatchObject({ id: "2", parentId: "1", title: "B", position: 2 });
  });
});

describe("extractError", () => {
  it("body.error 문구를 우선 사용", () => {
    expect(extractError(404, { error: "페이지를 찾을 수 없습니다" })).toBe("페이지를 찾을 수 없습니다");
  });
  it("409는 충돌 안내로 폴백", () => {
    expect(extractError(409, {})).toContain("다른 사용자");
  });
});
