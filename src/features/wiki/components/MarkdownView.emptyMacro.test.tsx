import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { MarkdownView } from "./MarkdownView";
import * as store from "../store/wikiStore";

beforeEach(() => {
  localStorage.clear();
  store.__resetForTest();
});

/**
 * 값이 빈 매크로(WIKI-1) — 편집기의 슬래시 삽입은 가짜 기본값 대신 빈 인자(`::pages-by-label[]`)로 저장한다.
 * 보기 화면은 빈 라벨로 스페이스 전체를 조회하지 않고 안내만 한다.
 */
describe("MarkdownView — 값이 빈 매크로", () => {
  it.each([
    ["::pages-by-label[]", "라벨이 지정되지 않았습니다"],
    ["::properties-report[]", "라벨이 지정되지 않았습니다"],
    ["::excerpt-include[]", "가져올 문서가 지정되지 않았습니다"],
  ])("%s → 안내 문구, 조회 없음", (markdown, text) => {
    const byLabel = vi.spyOn(store, "listPagesWithLabel");
    const byTitle = vi.spyOn(store, "lookupPagesByTitle");
    render(
      <MemoryRouter>
        <MarkdownView markdown={markdown} spaceId="sp1" />
      </MemoryRouter>,
    );
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(byLabel).not.toHaveBeenCalled();
    expect(byTitle).not.toHaveBeenCalled();
    byLabel.mockRestore();
    byTitle.mockRestore();
  });

  it("편집기가 새로 쓰는 표준 지시자(발췌 포함·상태)는 보기에서 그대로 살아난다", () => {
    render(
      <MemoryRouter>
        <MarkdownView markdown={"상태 :status[완료]{.success}"} spaceId="sp1" />
      </MemoryRouter>,
    );
    expect(screen.getByText("완료").closest(".md-status")).not.toBeNull();
  });
});
