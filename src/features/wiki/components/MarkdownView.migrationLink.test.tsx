import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MarkdownView } from "./MarkdownView";

/**
 * 이관 임시 링크(`dc-page:`·`notion-page:`)의 보기 렌더. 정리 pass(W5)가 위키 링크로 바꾸기 전까지
 * 본문에 남는 스킴이다 — 보기에서는 글자는 그대로 보이고, 모르는 스킴 href는 기본 urlTransform이
 * 지워 브라우저가 이 스킴으로 이동하려 하지 않는다. 두 스킴이 같은 대접을 받는지 고정한다.
 */
describe("MarkdownView — 이관 임시 링크", () => {
  it.each([
    ["dc-page", "[원본 문서](dc-page:12345)"],
    ["notion-page", "[하위 문서](notion-page:22222222-0000-4000-8000-000000000001)"],
  ])("%s: 글자는 남고 스킴 href는 노출되지 않는다", (_scheme, md) => {
    const { container } = render(<MarkdownView markdown={md} />);
    const label = md.slice(1, md.indexOf("]"));
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/(dc|notion)-page:/);
  });
});
