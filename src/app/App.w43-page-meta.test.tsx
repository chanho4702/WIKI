import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderApp } from "./testUtils";
import * as store from "../features/wiki/store/wikiStore";
import { mapPage, type PageDto } from "../features/wiki/store/mapping";

/*
 * WIKI-4 A — 백엔드 PageResponse가 메타(createdBy·updatedBy·createdAt·updatedAt)를 주면 화면이
 * 실제로 그 값을 쓴다. 예전에는 매퍼가 ""로 채워 편집자·수정일·"검증 후 수정됨"이 백엔드 모드에서
 * 늘 사라졌다. id는 목업 라우트(sp1/pg1)에 맞추고 나머지는 백엔드 응답을 매퍼에 통과시킨 값이다.
 */

beforeEach(() => {
  localStorage.clear();
  store.__resetForTest();
});
afterEach(() => vi.restoreAllMocks());

function backendPage(extra: Partial<PageDto>) {
  const dto: PageDto = {
    id: 1, spaceId: 1, parentId: null, title: "시작하기", content: "본문", version: 3,
    ...extra,
  };
  return { ...mapPage(dto), id: "pg1", spaceId: "sp1" };
}

describe("WIKI-4 페이지 메타 계약", () => {
  it("보기 상단에 마지막 편집자(이름 모르면 사용자 #id)와 수정일이 보인다", async () => {
    vi.spyOn(store, "getPage").mockResolvedValue(
      backendPage({ createdBy: 7, updatedBy: 9, createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-02T10:30:00Z" }),
    );
    renderApp("/spaces/sp1/pages/pg1");

    expect(await screen.findByRole("link", { name: /사용자 #9/ })).toBeInTheDocument();
    expect(screen.getByText("2026년 12월 2일 수정")).toBeInTheDocument();
    expect(screen.queryByText(/Invalid Date/)).not.toBeInTheDocument();
  });

  it("검증 시각보다 수정 시각이 늦으면 '검증 후 수정됨'을 붙인다", async () => {
    vi.spyOn(store, "getPage").mockResolvedValue(
      backendPage({
        updatedBy: 9,
        updatedAt: "2026-12-05T00:00:00Z",
        verifiedAt: "2026-12-01T00:00:00Z",
        verifiedBy: 9,
        verifiedUntil: "2099-01-01T00:00:00Z",
      }),
    );
    renderApp("/spaces/sp1/pages/pg1");

    expect(await screen.findByText(/^검증됨/)).toBeInTheDocument();
    expect(screen.getByText("검증 후 수정됨")).toBeInTheDocument();
  });

  it("메타를 안 주는 구버전 서버면 검증 후 수정 경고를 띄우지 않는다", async () => {
    vi.spyOn(store, "getPage").mockResolvedValue(
      backendPage({ verifiedAt: "2026-12-01T00:00:00Z", verifiedBy: 9, verifiedUntil: "2099-01-01T00:00:00Z" }),
    );
    renderApp("/spaces/sp1/pages/pg1");

    expect(await screen.findByText(/^검증됨/)).toBeInTheDocument();
    expect(screen.queryByText("검증 후 수정됨")).not.toBeInTheDocument();
  });

  it("편집 화면의 초안 배지는 서버가 준 작성자로 판정한다 — 남의 초안이면 '작성자·관리자만 보임'", async () => {
    vi.spyOn(store, "getPage").mockResolvedValue(
      backendPage({ status: "draft", createdBy: 9, updatedBy: 9, updatedAt: "2026-12-02T10:30:00Z" }),
    );
    renderApp("/spaces/sp1/pages/pg1/edit");

    expect(await screen.findByText("초안 — 작성자·관리자만 보임")).toBeInTheDocument();
  });

  it("작성자를 모르는 구버전 서버의 초안은 기본 문구(나만 보임)로 둔다", async () => {
    vi.spyOn(store, "getPage").mockResolvedValue(backendPage({ status: "draft" }));
    renderApp("/spaces/sp1/pages/pg1/edit");

    expect(await screen.findByText("초안 — 나만 보임")).toBeInTheDocument();
  });
});
