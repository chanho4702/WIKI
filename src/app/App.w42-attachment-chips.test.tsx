import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import * as store from "../features/wiki/store/wikiStore";
import {
  __resetForTest,
  addComment,
  getPage,
  updatePage,
  uploadAttachment,
} from "../features/wiki/store/wikiStore";
import { createSeedData } from "../mock/seed";

/**
 * 본문 파일 칩·동영상/오디오 인라인(N9) — 문서 보기 화면 통합.
 *
 * - 저장은 일반 마크다운 링크 `[파일명](/api/wiki/attachments/{id})` 그대로이고 보기가 칩·재생기로 승격한다.
 * - 칩의 파일명 글자는 메타 조회 전후로 같다 — 그 글자에 건 인라인 댓글 하이라이트가 살아남는다.
 * - 아래 첨부 목록은 링크로 참조한 파일도 "본문에서 사용 중"으로 센다.
 */

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
  localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:wiki-media") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});

async function seedBody() {
  const pdf = await uploadAttachment("pg2", new File([new Uint8Array(2048)], "규정.pdf", { type: "application/pdf" }));
  const clip = await uploadAttachment("pg2", new File([new Uint8Array(10)], "안내.mp4", { type: "video/mp4" }));
  const page = (await getPage("pg2"))!;
  await updatePage("pg2", {
    title: page.title,
    body: `${page.body}\n\n첨부 규정: [규정.pdf](/api/wiki/attachments/${pdf.id})\n\n[안내.mp4](/api/wiki/attachments/${clip.id})`,
  });
  return { pdf, clip };
}

describe("N9 본문 파일 칩·미디어", () => {
  it("문서 보기에서 칩(아이콘·파일명·크기)과 동영상 재생기가 보이고, 첨부 목록은 사용 중으로 센다", async () => {
    const { pdf } = await seedBody();
    renderApp("/spaces/sp1/pages/pg2");
    await screen.findByRole("heading", { level: 1, name: "팀 규칙" });

    const chip = await screen.findByRole("link", { name: "문서 규정.pdf, 2.0 KB, 내려받기" });
    expect(chip).toHaveAttribute("href", `/api/wiki/attachments/${pdf.id}`);
    const video = await waitFor(() => {
      const el = document.querySelector(".markdown-body video");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(video).toHaveAttribute("aria-label", "동영상: 안내.mp4");
    expect(video).not.toHaveAttribute("autoplay");

    const section = await screen.findByRole("region", { name: "첨부파일" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows.filter((row) => row.textContent?.includes("본문에서 사용 중"))).toHaveLength(2);
  });

  it("칩 파일명에 건 인라인 댓글 하이라이트는 메타(크기)가 붙은 뒤에도 남는다", async () => {
    await seedBody();
    await addComment("pg2", "최신본 맞나요?", null, { quote: "규정.pdf", occurrence: 0 });
    const user = userEvent.setup();
    const download = vi.spyOn(store, "fetchAttachmentContent");
    renderApp("/spaces/sp1/pages/pg2");

    await screen.findByRole("link", { name: /규정\.pdf, 2\.0 KB/ });
    const mark = await screen.findByRole("button", { name: /본문 댓글 보기: 규정\.pdf/ });
    await user.click(mark);
    const box = await screen.findByRole("complementary", { name: "본문 댓글" });
    expect(within(box).getByText("최신본 맞나요?")).toBeInTheDocument();
    // 하이라이트는 칩(내려받기 링크) 안에 있다 — 누른 것이 내려받기로 새지 않는다
    expect(download).not.toHaveBeenCalled();
    download.mockRestore();
  });

  it("읽기 전용(공개 문서) 화면에서도 칩·재생기가 보인다", async () => {
    await seedBody();
    renderApp("/spaces/sp1/pages/pg2", { readOnly: true });
    expect(await screen.findByRole("link", { name: "문서 규정.pdf, 2.0 KB, 내려받기" })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector(".markdown-body video")).not.toBeNull());
  });
});
