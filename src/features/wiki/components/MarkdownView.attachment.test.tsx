import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { MarkdownView } from "./MarkdownView";
import * as store from "../store/wikiStore";
import { MEDIA_BLOB_MAX_BYTES } from "./AttachmentChip";

/**
 * 본문 파일 칩·동영상/오디오 인라인(N9). 저장은 일반 마크다운 링크 그대로이고 보기가 승격한다.
 * 목업 저장소에 실제로 파일을 올려 메타데이터(파일명·크기·서버 판정 형식)가 화면까지 오는 길을 탄다.
 */

const file = (name: string, type: string, size = 3) => new File([new Uint8Array(size)], name, { type });

beforeEach(() => {
  localStorage.clear();
  store.__resetForTest();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:wiki-media") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});

afterEach(() => vi.restoreAllMocks());

function view(markdown: string) {
  return render(
    <MemoryRouter>
      <MarkdownView markdown={markdown} spaceId="sp1" pageId="pg1" />
    </MemoryRouter>,
  );
}

describe("MarkdownView 첨부 칩", () => {
  it("비이미지 첨부 링크는 아이콘·파일명·크기 칩이 되고 위키 라우터 링크가 아니다", async () => {
    const pdf = await store.uploadAttachment("pg1", file("보고서.pdf", "application/pdf", 1536));
    const { container } = view(`회의 자료: [보고서.pdf](/api/wiki/attachments/${pdf.id}) 참고`);

    const chip = await screen.findByRole("link", { name: "문서 보고서.pdf, 1.5 KB, 내려받기" });
    expect(chip).toHaveClass("attachment-chip");
    expect(chip).toHaveAttribute("href", `/api/wiki/attachments/${pdf.id}`);
    expect(chip).toHaveAttribute("download", "보고서.pdf");
    expect(chip).not.toHaveClass("wiki-link");
    expect(chip.querySelector(".attachment-chip__icon svg")).not.toBeNull();
    // 크기는 조회 뒤 붙는 글자라 인라인 댓글 앵커에서 뺀다
    expect(chip.querySelector(".attachment-chip__size")).toHaveAttribute("data-anchor-ignore");
    expect(container.textContent).toContain("회의 자료:");
  });

  it("메타를 모르면(pageId 없음·다른 문서 첨부) 링크 글자로 칩을 그리고 확장자로 아이콘을 고른다", () => {
    render(<MarkdownView markdown={"[data.zip](/api/wiki/attachments/77)"} />);
    const chip = screen.getByRole("link", { name: "압축 파일 data.zip, 내려받기" });
    expect(chip).toHaveAttribute("data-kind", "archive");
    expect(chip.querySelector(".attachment-chip__size")).toBeNull();
  });

  it("칩을 누르면 인증 fetch로 받아 저장한다(링크를 그대로 따라가면 헤더 인증이 없어 401)", async () => {
    const zip = await store.uploadAttachment("pg1", file("data.zip", "application/zip"));
    const spy = vi.spyOn(store, "fetchAttachmentContent");
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    view(`[data.zip](/api/wiki/attachments/${zip.id})`);

    const chip = await screen.findByRole("link", { name: /data\.zip, 3 B, 내려받기/ });
    fireEvent.click(chip);
    await waitFor(() => expect(spy).toHaveBeenCalledWith(zip.id));
    await waitFor(() => expect(clicked).toHaveBeenCalled());
  });

  it("내려받기에 실패하면 칩 옆에 원인을 알린다", async () => {
    vi.spyOn(store, "fetchAttachmentContent").mockRejectedValue(new Error("이 페이지를 볼 권한이 없습니다"));
    render(<MarkdownView markdown={"[a.txt](/api/wiki/attachments/5)"} />);
    fireEvent.click(screen.getByRole("link", { name: /a\.txt/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("이 페이지를 볼 권한이 없습니다");
  });

  it("이미지 문법은 칩이 아니라 기존 이미지 렌더를 탄다", async () => {
    const png = await store.uploadAttachment("pg1", file("a.png", "image/png"));
    view(`![그림](/api/wiki/attachments/${png.id}/inline)`);
    await screen.findByRole("img", { name: "그림" });
    expect(document.querySelector(".attachment-chip")).toBeNull();
  });
});

describe("MarkdownView 동영상·오디오 인라인", () => {
  it("서버가 video/mp4로 판정한 첨부는 컨트롤이 있는 video — 자동 재생 없음·메타데이터만 미리 읽기", async () => {
    const clip = await store.uploadAttachment("pg1", file("시연.mp4", "video/mp4"));
    const { container } = view(`[시연.mp4](/api/wiki/attachments/${clip.id})`);

    const video = await waitFor(() => {
      const el = container.querySelector("video");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(video).toHaveAttribute("controls");
    expect(video).toHaveAttribute("preload", "metadata");
    expect(video).not.toHaveAttribute("autoplay");
    expect(video).toHaveAttribute("aria-label", "동영상: 시연.mp4");
    expect(video).toHaveAttribute("src", "blob:wiki-media");
    // 캡션 칩이 남아 파일명 글자·내려받기 경로가 그대로다
    expect(screen.getByRole("link", { name: /시연\.mp4, 3 B, 내려받기/ })).toBeInTheDocument();
  });

  it.each([
    ["voice.mp3", "audio/mpeg"],
    ["voice.ogg", "audio/ogg"],
    ["voice.wav", "audio/wav"],
    ["voice.m4a", "audio/mp4"],
  ])("%s(%s)는 audio로 재생한다", async (name, type) => {
    const a = await store.uploadAttachment("pg1", file(name, type));
    const { container } = view(`[${name}](/api/wiki/attachments/${a.id})`);
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    const audio = container.querySelector("audio")!;
    expect(audio).toHaveAttribute("controls");
    expect(audio).toHaveAttribute("preload", "metadata");
    expect(audio).toHaveAttribute("aria-label", `오디오: ${name}`);
  });

  it("허용 목록 밖(mov 등 서버가 octet-stream으로 저장한 것)은 재생기 없이 칩", async () => {
    const mov = await store.uploadAttachment("pg1", file("clip.mov", "video/quicktime"));
    const { container } = view(`[clip.mov](/api/wiki/attachments/${mov.id})`);
    await screen.findByRole("link", { name: "동영상 clip.mov, 3 B, 내려받기" });
    expect(container.querySelector("video")).toBeNull();
  });

  it("인증이 필요한 설치에서 상한보다 큰 동영상은 통째로 받지 않고 내려받기로 안내한다", async () => {
    const clip = await store.uploadAttachment("pg1", file("big.mp4", "video/mp4"));
    vi.spyOn(store, "listAttachments").mockResolvedValue([{ ...clip, sizeBytes: MEDIA_BLOB_MAX_BYTES + 1 }]);
    const inline = vi.spyOn(store, "fetchInlineAttachment");
    const { container } = view(`[big.mp4](/api/wiki/attachments/${clip.id})`);
    expect(await screen.findByText(/미리 재생하지 않습니다/)).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
    expect(inline).not.toHaveBeenCalled();
  });

  it("익명 인스턴스(스트리밍 주소가 있으면)는 Blob 없이 주소를 그대로 src로 쓴다 — 크기 상한 없음", async () => {
    const clip = await store.uploadAttachment("pg1", file("big.mp4", "video/mp4"));
    vi.spyOn(store, "listAttachments").mockResolvedValue([{ ...clip, sizeBytes: MEDIA_BLOB_MAX_BYTES * 4 }]);
    vi.spyOn(store, "attachmentStreamUrl").mockImplementation((id) => `/api/docs/attachments/${id}/inline`);
    const inline = vi.spyOn(store, "fetchInlineAttachment");
    const { container } = view(`[big.mp4](/api/wiki/attachments/${clip.id})`);
    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
    expect(container.querySelector("video")).toHaveAttribute("src", `/api/docs/attachments/${clip.id}/inline`);
    expect(inline).not.toHaveBeenCalled();
  });

  it("재생기를 못 불러오면 원인을 알리고 칩은 남는다", async () => {
    const clip = await store.uploadAttachment("pg1", file("x.webm", "video/webm"));
    vi.spyOn(store, "fetchInlineAttachment").mockRejectedValue(new Error("인라인 표시를 허용하지 않는 첨부 형식입니다"));
    view(`[x.webm](/api/wiki/attachments/${clip.id})`);
    expect(await screen.findByRole("alert")).toHaveTextContent("동영상을 불러오지 못했습니다");
    expect(screen.getByRole("link", { name: /x\.webm/ })).toBeInTheDocument();
  });
});
