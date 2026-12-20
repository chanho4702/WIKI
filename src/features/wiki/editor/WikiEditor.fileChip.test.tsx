import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";

const store = vi.hoisted(() => ({
  uploadAttachment: vi.fn(),
  confirmAttachments: vi.fn(),
  deleteAttachment: vi.fn(),
  fetchInlineAttachment: vi.fn(),
  listAttachments: vi.fn(),
}));

vi.mock("../store/wikiStore", () => ({
  uploadAttachment: store.uploadAttachment,
  confirmAttachments: store.confirmAttachments,
  deleteAttachment: store.deleteAttachment,
  listAttachments: store.listAttachments,
  inlineAttachmentUrl: (id: string) => `/api/wiki/attachments/${id}/inline`,
  attachmentIdFromInlineUrl: (src: string) =>
    /^\/api\/wiki\/attachments\/(\d+)\/inline$/.exec(src)?.[1] ?? null,
  fetchInlineAttachment: store.fetchInlineAttachment,
  listChildren: vi.fn(async () => []),
  searchPageTitles: vi.fn(async () => []),
  lookupPagesByTitle: vi.fn(async () => []),
}));

import { WikiEditor, type WikiEditorHandle } from "./WikiEditor";
import { editorRegistry } from "./editorTestRegistry";
import * as Y from "yjs";
import { buildCollaborationExtensions } from "./extensions/collaboration";
import { EDITOR_SCHEMA_VERSION } from "./collaboration/session";

/**
 * 본문 파일 칩(N9) — 이미지가 아닌 파일을 올리면 본문에 **일반 마크다운 링크**
 * `[파일명](/api/wiki/attachments/{id})`가 들어가고 편집기는 그 링크 마크를 칩으로 꾸미기만 한다.
 */
describe("WikiEditor 파일 칩", () => {
  beforeEach(() => {
    store.uploadAttachment.mockReset();
    store.confirmAttachments.mockReset().mockResolvedValue(undefined);
    store.deleteAttachment.mockReset().mockResolvedValue(undefined);
    store.listAttachments.mockReset().mockResolvedValue([]);
    store.fetchInlineAttachment.mockReset().mockResolvedValue(new Blob([new Uint8Array([1])], { type: "image/png" }));
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:wiki-image") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  });

  const fileInput = (container: HTMLElement) =>
    container.querySelector("input[aria-label='첨부할 파일 선택']") as HTMLInputElement;

  it("파일 선택으로 올린 문서는 확정 첨부(pending 아님)로 올라가고 링크로 저장된다", async () => {
    store.uploadAttachment.mockResolvedValue({
      id: "5", pageId: "2", filename: "회의록.pdf", contentType: "application/pdf", sizeBytes: 2048,
    });
    const ref = createRef<WikiEditorHandle>();
    const { container } = render(<WikiEditor ref={ref} initialMarkdown="본문" spaceId="sp1" pageId="2" />);
    await waitFor(() => expect(editorRegistry.current).toBeTruthy());
    const file = new File(["%PDF-"], "회의록.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput(container), { target: { files: [file] } });

    await waitFor(() => expect(store.uploadAttachment).toHaveBeenCalled());
    const [, sent, options] = store.uploadAttachment.mock.calls[0];
    expect(sent).toBe(file);
    expect(options.pending).toBeUndefined();
    await waitFor(() => expect(ref.current!.getMarkdown()).toContain("[회의록.pdf](/api/wiki/attachments/5)"));

    // 칩 데코레이션 — 링크 마크에 클래스·아이콘, 아는 크기는 뒤에
    const chip = container.querySelector(".attachment-chip-mark") as HTMLElement;
    expect(chip).not.toBeNull();
    expect(chip.dataset.kind).toBe("document");
    expect(container.querySelector(".attachment-chip-mark__icon svg")).not.toBeNull();
    await waitFor(() => expect(container.querySelector(".attachment-chip-mark__size")).toHaveTextContent("2.0 KB"));

    // 확정 첨부라 저장·취소 정리 대상이 아니다(컨플처럼 페이지 첨부로 남는다)
    await ref.current!.finalizePendingUploads();
    expect(store.confirmAttachments).not.toHaveBeenCalled();
    expect(store.deleteAttachment).not.toHaveBeenCalled();
  });

  it("붙여넣기·끌어 놓기에 섞인 파일은 이미지는 이미지로, 나머지는 칩으로 나눠 올린다", async () => {
    store.uploadAttachment.mockImplementation(async (_p: string, f: File) => (
      f.type === "image/png"
        ? { id: "8", pageId: "2", filename: f.name, contentType: "image/png", sizeBytes: 1 }
        : { id: "9", pageId: "2", filename: f.name, contentType: "application/octet-stream", sizeBytes: 1 }
    ));
    const ref = createRef<WikiEditorHandle>();
    const { container } = render(<WikiEditor ref={ref} initialMarkdown="본문" spaceId="sp1" pageId="2" />);
    await waitFor(() => expect(editorRegistry.current).toBeTruthy());
    const png = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
    const zip = new File([new Uint8Array([2])], "b.zip", { type: "application/zip" });
    fireEvent.paste(container.querySelector(".wiki-editor")!, { clipboardData: { files: [png, zip] } });

    await waitFor(() => expect(store.uploadAttachment).toHaveBeenCalledTimes(2));
    expect(store.uploadAttachment.mock.calls.find((c) => c[1] === png)![2]).toMatchObject({ pending: true });
    expect(store.uploadAttachment.mock.calls.find((c) => c[1] === zip)![2].pending).toBeUndefined();
    await waitFor(() => {
      const md = ref.current!.getMarkdown();
      expect(md).toContain("/api/wiki/attachments/8/inline");
      expect(md).toContain("[b.zip](/api/wiki/attachments/9)");
    });
    // 예전 "이미지만 올릴 수 있습니다" 거부는 없다
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("고칠 수 없는 동안(editable=false)은 붙여넣기·끌어 놓기·파일 선택을 올리지 않고 툴바도 막는다", async () => {
    const ref = createRef<WikiEditorHandle>();
    const { container, rerender } = render(
      <WikiEditor ref={ref} initialMarkdown="본문" spaceId="sp1" pageId="2" editable={false} />,
    );
    await waitFor(() => expect(editorRegistry.current).toBeTruthy());
    const zip = new File([new Uint8Array([2])], "b.zip", { type: "application/zip" });
    fireEvent.paste(container.querySelector(".wiki-editor")!, { clipboardData: { files: [zip] } });
    fireEvent.drop(container.querySelector(".wiki-editor")!, { dataTransfer: { files: [zip], types: ["Files"] } });
    fireEvent.change(fileInput(container), { target: { files: [zip] } });

    const toolbar = screen.getByRole("toolbar", { name: "편집 도구" });
    expect(toolbar).toHaveAttribute("inert");
    expect(toolbar).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "굵게" })).toBeDisabled();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(store.uploadAttachment).not.toHaveBeenCalled();
    expect(ref.current!.getMarkdown()).toBe("본문");

    // 잠금이 풀리면 같은 진입점이 다시 올린다
    store.uploadAttachment.mockResolvedValue({
      id: "9", pageId: "2", filename: "b.zip", contentType: "application/zip", sizeBytes: 1,
    });
    rerender(<WikiEditor ref={ref} initialMarkdown="본문" spaceId="sp1" pageId="2" editable />);
    expect(toolbar).not.toHaveAttribute("inert");
    fireEvent.paste(container.querySelector(".wiki-editor")!, { clipboardData: { files: [zip] } });
    await waitFor(() => expect(store.uploadAttachment).toHaveBeenCalledTimes(1));
  });

  it("저장된 첨부 링크를 열면 칩으로 보이고 마크다운은 그대로 돌아간다(새 노드 없음)", async () => {
    store.listAttachments.mockResolvedValue([
      { id: "3", pageId: "2", filename: "data.zip", contentType: "application/octet-stream", sizeBytes: 3 * 1024 * 1024 },
    ]);
    const markdown = "자료: [data.zip](/api/wiki/attachments/3) 끝";
    const ref = createRef<WikiEditorHandle>();
    const { container } = render(<WikiEditor ref={ref} initialMarkdown={markdown} spaceId="sp1" pageId="2" />);
    await waitFor(() => expect(container.querySelector(".attachment-chip-mark")).not.toBeNull());
    expect((container.querySelector(".attachment-chip-mark") as HTMLElement).dataset.kind).toBe("archive");
    await waitFor(() => expect(store.listAttachments).toHaveBeenCalledWith("2"));
    await waitFor(() => expect(container.querySelector(".attachment-chip-mark__size")).toHaveTextContent("3.0 MB"));
    expect(ref.current!.getMarkdown()).toBe(markdown);
    expect(editorRegistry.current!.schema.nodes.attachmentChip).toBeUndefined();
  });

  it("공동 편집에서도 링크 마크라 스키마 버전을 올리지 않는다", async () => {
    // 새 노드를 더했다면 EDITOR_SCHEMA_VERSION을 올려야 한다(editor/CLAUDE.md) — 마크 승격이라 그대로다.
    expect(EDITOR_SCHEMA_VERSION).toBe(2);
    store.uploadAttachment.mockResolvedValue({
      id: "71", pageId: "2", filename: "shared.docx", contentType: "application/octet-stream", sizeBytes: 12,
    });
    const document = new Y.Doc();
    const ref = createRef<WikiEditorHandle>();
    const view = render(
      <WikiEditor ref={ref} initialMarkdown="" spaceId="sp1" pageId="2"
        collaborationExtensions={buildCollaborationExtensions({ document })} />,
    );
    fireEvent.change(fileInput(view.container), {
      target: { files: [new File(["x"], "shared.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })] },
    });
    await waitFor(() => expect(ref.current!.getMarkdown()).toContain("[shared.docx](/api/wiki/attachments/71)"));
    expect(store.confirmAttachments).not.toHaveBeenCalled();
    view.unmount();
    document.destroy();
  });

  it("페이지를 아직 저장하지 않았으면 파일을 올리지 않고 알린다", async () => {
    const { container } = render(<WikiEditor initialMarkdown="" spaceId="sp1" />);
    fireEvent.change(fileInput(container), { target: { files: [new File(["x"], "a.zip")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("파일을 올리려면 페이지를 먼저 저장해야 합니다.");
    expect(store.uploadAttachment).not.toHaveBeenCalled();
  });
});
