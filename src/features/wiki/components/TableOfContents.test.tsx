import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { extractHeadings, scrollToWikiHeading, TableOfContents } from "./TableOfContents";
import { MarkdownView } from "./MarkdownView";

describe("extractHeadings", () => {
  it("heading 1~3을 문서 순서대로 추출한다", () => {
    const md = ["# 제목", "본문", "## 소제목 A", "내용", "### 소소제목"].join("\n");
    expect(extractHeadings(md)).toEqual([
      { level: 1, slug: "제목", text: "제목" },
      { level: 2, slug: "소제목-a", text: "소제목 A" },
      { level: 3, slug: "소소제목", text: "소소제목" },
    ]);
  });

  it("heading 4 이상은 목차에 포함하지 않는다", () => {
    const md = ["# A", "## B", "### C", "#### D(4레벨)"].join("\n");
    const headings = extractHeadings(md);
    expect(headings.map((h) => h.text)).toEqual(["A", "B", "C"]);
  });

  it("코드 펜스(```) 내부의 # 줄은 heading으로 취급하지 않는다", () => {
    const md = ["# 진짜 제목", "```", "# 코드 안의 주석", "## 이것도 아님", "```", "## 진짜 소제목", "### 진짜 소소제목"].join(
      "\n",
    );
    const headings = extractHeadings(md);
    expect(headings.map((h) => h.text)).toEqual(["진짜 제목", "진짜 소제목", "진짜 소소제목"]);
  });

  it("~~~ 펜스도 동일하게 제외한다", () => {
    const md = ["# 하나", "~~~", "# 안 셈", "~~~", "## 둘", "### 셋"].join("\n");
    expect(extractHeadings(md).map((h) => h.text)).toEqual(["하나", "둘", "셋"]);
  });

  it("중복 heading 텍스트는 slugger 규칙대로 -1, -2가 붙는다", () => {
    const md = ["# 제목", "## 제목", "### 제목"].join("\n");
    expect(extractHeadings(md).map((h) => h.slug)).toEqual(["제목", "제목-1", "제목-2"]);
  });

  it("h4~h6도 slug 계산에는 참여해 occurrence 번호가 실제 렌더 결과와 어긋나지 않는다", () => {
    // h1 "소개" → 소개, h4 "소개"(목차엔 안 나오지만 slugger는 소비) → 소개-1, h1 "소개" → 소개-2
    const md = ["# 소개", "#### 소개", "# 소개", "## 더미1", "### 더미2"].join("\n");
    const headings = extractHeadings(md);
    expect(headings.map((h) => ({ text: h.text, slug: h.slug }))).toEqual([
      { text: "소개", slug: "소개" },
      { text: "소개", slug: "소개-2" },
      { text: "더미1", slug: "더미1" },
      { text: "더미2", slug: "더미2" },
    ]);
  });

  it("굵게/기울임/인라인 코드 서식을 제거하고 slug를 계산한다", () => {
    const md = ["# **굵은** 제목", "## *기울인* 소제목", "### `코드` 소소제목"].join("\n");
    const headings = extractHeadings(md);
    expect(headings.map((h) => h.text)).toEqual(["굵은 제목", "기울인 소제목", "코드 소소제목"]);
    expect(headings.map((h) => h.slug)).toEqual(["굵은-제목", "기울인-소제목", "코드-소소제목"]);
  });

  it("[[위키링크]]는 제목만 남기고, [라벨](url)은 라벨만 남긴다", () => {
    const md = ["# [[시작하기]] 안내", "## [문서](https://example.com) 참고", "### 세 번째"].join("\n");
    const headings = extractHeadings(md);
    expect(headings.map((h) => h.text)).toEqual(["시작하기 안내", "문서 참고", "세 번째"]);
  });

  // 리뷰어 Important 1 — [[ ]] 안쪽 패딩을 trim하지 않으면 이중 공백이 생겨
  // rehype-slug(실제 렌더 id)와 slug가 어긋난다. resolveWikiLinks(lib/wikiLinks.ts)가
  // title=raw.trim()을 하는 것과 동일한 계약을 맞춰야 한다.
  it("[[ 제목 ]]처럼 내부에 패딩이 있어도 trim된 라벨로 합쳐 이중 공백을 만들지 않는다", () => {
    const md = ["# 안내 [[ 시작하기 ]] 참고", "## 둘", "### 셋"].join("\n");
    const headings = extractHeadings(md);
    expect(headings[0].text).toBe("안내 시작하기 참고");
    expect(headings[0].slug).toBe("안내-시작하기-참고");
  });

  it("빈 heading이나 heading이 하나도 없으면 빈 배열을 반환한다", () => {
    expect(extractHeadings("본문만 있는 문서입니다.")).toEqual([]);
  });
});

describe("TableOfContents", () => {
  it("heading이 3개 미만이면 아무것도 렌더하지 않는다", () => {
    const md = ["# 제목", "## 소제목"].join("\n");
    const { container } = render(<TableOfContents markdown={md} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("heading이 3개 이상이면 nav.page-toc로 링크 목록을 렌더한다", () => {
    const md = ["# 제목", "본문", "## 소제목 A", "내용", "### 소소제목"].join("\n");
    render(<TableOfContents markdown={md} />);
    const nav = screen.getByRole("navigation", { name: "목차" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "제목" })).toHaveAttribute("href", "#제목");
    expect(screen.getByRole("link", { name: "소제목 A" })).toHaveAttribute("href", "#소제목-a");
    expect(screen.getByRole("link", { name: "소소제목" })).toHaveAttribute("href", "#소소제목");
  });

  it("레벨별로 다른 클래스를 부여해 들여쓰기를 구분한다", () => {
    const md = ["# 제목", "## 소제목", "### 소소제목"].join("\n");
    const { container } = render(<TableOfContents markdown={md} />);
    expect(container.querySelector("li.page-toc-level-1")).not.toBeNull();
    expect(container.querySelector("li.page-toc-level-2")).not.toBeNull();
    expect(container.querySelector("li.page-toc-level-3")).not.toBeNull();
  });

  // 리뷰어 Important 1 회귀 — [[ 제목 ]] 내부 패딩이 있는 heading을 TableOfContents와
  // MarkdownView(rehype-slug) 양쪽에 같은 마크다운으로 넣어 slug(href)와 실제 id가 일치하는지 대조.
  it("내부 패딩이 있는 위키링크 heading도 rehype-slug id와 TOC href가 일치한다", () => {
    const md = ["# 안내 [[ 시작하기 ]] 참고", "## 둘", "### 셋"].join("\n");

    render(<TableOfContents markdown={md} />);
    const link = screen.getByRole("link", { name: "안내 시작하기 참고" });
    expect(link).toHaveAttribute("href", "#안내-시작하기-참고");

    // 실사용(PageViewPage)과 동일하게 wikiMode(pages+spaceId)로 렌더 — [[ ]]가 실제로 링크 라벨로 치환된다
    const { container } = render(
      <MemoryRouter>
        <MarkdownView markdown={md} spaceId="sp1" />
      </MemoryRouter>,
    );
    const heading = container.querySelector("h1");
    expect(heading).toHaveAttribute("id", "안내-시작하기-참고");
  });

  it("목차 클릭은 상위 문서가 아니라 .wiki-content만 스크롤한다", () => {
    const { container } = render(
      <main className="wiki-content" style={{ paddingTop: 24 }}>
        <TableOfContents markdown={"# 회의록\n\n## 참석자\n\n## 안건"} variant="inline" />
        <h2 id="참석자">참석자</h2>
      </main>,
    );
    const main = container.querySelector<HTMLElement>(".wiki-content")!;
    const heading = container.querySelector<HTMLElement>("#참석자")!;
    Object.defineProperty(main, "scrollTop", { value: 120, writable: true });
    main.getBoundingClientRect = () => ({ top: 100 } as DOMRect);
    heading.getBoundingClientRect = () => ({ top: 400 } as DOMRect);
    const scrollTo = vi.fn();
    main.scrollTo = scrollTo;

    fireEvent.click(screen.getByRole("link", { name: "참석자" }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 396, behavior: "auto" });
    expect(decodeURIComponent(window.location.hash.slice(1))).toBe("참석자");
    window.history.replaceState(null, "", window.location.pathname);
  });

  it("문서 상단 sticky 막대가 있으면 그 실제 높이만큼 더 내려 헤딩을 막대 아래에 둔다", () => {
    const { container } = render(
      <main className="wiki-content" style={{ paddingTop: 24 }}>
        <div className="page-view-bar">경로 · 공유 · 편집</div>
        <TableOfContents markdown={"# 회의록\n\n## 참석자\n\n## 안건"} variant="inline" />
        <h2 id="참석자">참석자</h2>
      </main>,
    );
    const main = container.querySelector<HTMLElement>(".wiki-content")!;
    const bar = container.querySelector<HTMLElement>(".page-view-bar")!;
    const heading = container.querySelector<HTMLElement>("#참석자")!;
    Object.defineProperty(main, "scrollTop", { value: 120, writable: true });
    main.getBoundingClientRect = () => ({ top: 100 } as DOMRect);
    // 좁은 화면에서 줄바꿈돼 48px보다 커진 막대
    bar.getBoundingClientRect = () => ({ top: 100, height: 92 } as DOMRect);
    heading.getBoundingClientRect = () => ({ top: 400 } as DOMRect);
    const scrollTo = vi.fn();
    main.scrollTo = scrollTo;

    // 헤딩 URL 경로(PageViewPage의 hash 효과)도 같은 함수를 쓴다
    expect(scrollToWikiHeading("참석자")).toBe(true);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 304, behavior: "auto" });
    // 브라우저의 뒤늦은 기본 앵커 점프도 막대 아래에 멈추게 — app.css scroll-padding이 읽는 실측 높이
    expect(main.style.getPropertyValue("--page-view-bar-height")).toBe("92px");

    fireEvent.click(screen.getByRole("link", { name: "참석자" }));
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 304, behavior: "auto" });
    window.history.replaceState(null, "", window.location.pathname);
  });
});
