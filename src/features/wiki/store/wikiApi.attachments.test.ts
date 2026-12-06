import { afterEach, describe, expect, it, vi } from "vitest";
import * as client from "./apiClient";

function once(status: number, body: unknown) {
  return vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
}
afterEach(() => vi.restoreAllMocks());

describe("wikiApi attachments", () => {
  it("listAttachments → AttachmentResponse[]를 Attachment[]로 매핑(id string, pageId 주입)", async () => {
    once(200, [{
      id: 3,
      filename: "a.png",
      contentType: "image/png",
      sizeBytes: 10,
      checksumSha256: "a".repeat(64),
    }]);
    const { listAttachments } = await import("./wikiApi");
    const list = await listAttachments("2");
    expect(list[0]).toMatchObject({
      id: "3",
      pageId: "2",
      filename: "a.png",
      contentType: "image/png",
      sizeBytes: 10,
      checksumSha256: "a".repeat(64),
    });
  });

  it("uploadAttachment → multipart FormData로 POST(Content-Type 헤더 미지정 — 브라우저가 boundary를 채움)", async () => {
    const spy = once(200, { id: 4, filename: "b.txt", contentType: "text/plain", sizeBytes: 5 });
    const { uploadAttachment } = await import("./wikiApi");
    const file = new File(["hello"], "b.txt", { type: "text/plain" });
    const att = await uploadAttachment("2", file);

    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe("/api/wiki/pages/2/attachments");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get("file")).toBe(file);
    // Content-Type을 명시하면 브라우저가 multipart boundary를 못 채운다 — 헤더 자체가 없어야 한다.
    expect(init?.headers).toBeUndefined();

    expect(att).toMatchObject({ id: "4", pageId: "2", filename: "b.txt", contentType: "text/plain", sizeBytes: 5 });
  });

  it("attachmentUrl → fetch 없이 다운로드 URL 문자열만 생성", () => {
    const spy = vi.spyOn(client, "sharedApiFetch");
    // 동적 import는 위 테스트들에서 이미 캐시됨 — 여기선 require 스타일로 동기 검증
    return import("./wikiApi").then(({ attachmentUrl }) => {
      expect(attachmentUrl("7")).toBe("/api/wiki/attachments/7");
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it("fetchAttachmentContent → 인증 fetch로 내려받기 경로를 Blob으로 받는다(헤더 인증만 있는 계약)", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(
      new Response(new Uint8Array([1, 2]), { status: 200 }),
    );
    const { fetchAttachmentContent } = await import("./wikiApi");
    const blob = await fetchAttachmentContent("9");
    expect(spy.mock.calls[0][0]).toBe("/api/wiki/attachments/9");
    expect(blob.size).toBe(2);
  });

  it("fetchAttachmentContent 실패는 서버 문구로 던진다", async () => {
    once(403, { error: "이 페이지를 볼 권한이 없습니다" });
    const { fetchAttachmentContent } = await import("./wikiApi");
    await expect(fetchAttachmentContent("9")).rejects.toThrow("이 페이지를 볼 권한이 없습니다");
  });

  it("attachmentStreamUrl → 로그인하는 팀 위키는 null(미디어 요소가 Authorization을 못 싣는다)", async () => {
    const { attachmentStreamUrl } = await import("./wikiApi");
    expect(attachmentStreamUrl("9")).toBeNull();
  });

  it("pending 업로드는 진행률·취소 가능한 XHR 경로를 사용한다", async () => {
    const response = new Response(JSON.stringify({
      id: 5,
      filename: "editor.png",
      contentType: "image/png",
      sizeBytes: 7,
    }), { status: 201, headers: { "Content-Type": "application/json" } });
    const spy = vi.spyOn(client, "sharedApiUpload").mockResolvedValueOnce(response);
    const controller = new AbortController();
    const onProgress = vi.fn();
    const { uploadAttachment } = await import("./wikiApi");
    const file = new File(["png"], "editor.png", { type: "image/png" });

    await uploadAttachment("2", file, {
      pending: true,
      signal: controller.signal,
      onProgress,
    });

    expect(spy).toHaveBeenCalledWith(
      "/api/wiki/pages/2/attachments?pending=true",
      expect.any(FormData),
      expect.objectContaining({ pending: true, signal: controller.signal, onProgress }),
    );
  });

  it("confirmAttachments → 본문에 남은 ID를 한 요청으로 확정한다", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch")
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const { confirmAttachments } = await import("./wikiApi");

    await confirmAttachments("2", ["7", "8"]);

    expect(spy).toHaveBeenCalledWith("/api/wiki/pages/2/attachments/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attachmentIds: [7, 8] }),
    });
  });

  it("inlineAttachmentUrl → host 없는 durable 경로를 만들고 ID를 다시 읽는다", async () => {
    const { inlineAttachmentUrl, attachmentIdFromInlineUrl } = await import("./wikiApi");
    const url = inlineAttachmentUrl("7");
    expect(url).toBe("/api/wiki/attachments/7/inline");
    expect(attachmentIdFromInlineUrl(url)).toBe("7");
    expect(attachmentIdFromInlineUrl("https://evil.example/api/wiki/attachments/7/inline")).toBeNull();
  });

  it("fetchInlineAttachment → 인증 fetch 경로로 blob을 받는다", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const spy = vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(new Response(bytes, {
      status: 200,
      headers: { "Content-Type": "image/png" },
    }));
    const controller = new AbortController();
    const { fetchInlineAttachment } = await import("./wikiApi");

    const blob = await fetchInlineAttachment("8", controller.signal);

    expect(spy).toHaveBeenCalledWith("/api/wiki/attachments/8/inline", { signal: controller.signal });
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBe(bytes.byteLength);
  });

  it("deleteAttachment → DELETE 호출", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(new Response(null, { status: 204 }));
    const { deleteAttachment } = await import("./wikiApi");
    await deleteAttachment("9");
    expect(spy).toHaveBeenCalledWith("/api/wiki/attachments/9", { method: "DELETE" });
  });
});
