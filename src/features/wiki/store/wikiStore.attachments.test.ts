import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetForTest,
  attachmentStreamUrl,
  confirmAttachments,
  deleteAttachment,
  fetchAttachmentContent,
  fetchInlineAttachment,
  listAttachments,
  updatePage,
  getPage,
  uploadAttachment,
} from "./wikiStore";

/**
 * 목업 첨부(N9) — 예전 목업은 업로드를 거부해 파일 칩·미디어를 목업/dev에서 볼 수 없었다.
 * 서버와 같은 규칙을 따른다: 숫자 id(본문 정규 경로 `/api/wiki/attachments/{id}`가 숫자만 받는다),
 * 인라인 허용 목록 밖이면 `/inline`이 거부, 같은 이름의 확정 첨부는 새 버전(같은 id).
 * 파일 내용은 메모리에만 둔다(localStorage 용량) — 메타데이터만 저장된다.
 */
beforeEach(() => {
  localStorage.clear();
  __resetForTest();
});

const file = (name: string, type: string, bytes = [1, 2, 3]) => new File([new Uint8Array(bytes)], name, { type });

describe("목업 첨부", () => {
  it("올린 파일이 숫자 id로 목록에 보이고 크기·형식이 남는다", async () => {
    const a = await uploadAttachment("pg1", file("보고서.pdf", "application/pdf"));
    expect(a.id).toMatch(/^\d+$/);
    expect(a).toMatchObject({ pageId: "pg1", filename: "보고서.pdf", contentType: "application/pdf", sizeBytes: 3 });
    expect(await listAttachments("pg1")).toMatchObject([{ id: a.id, filename: "보고서.pdf" }]);
    expect(await listAttachments("pg2")).toEqual([]);
  });

  it("서버 스니핑처럼 허용 목록 밖 형식은 application/octet-stream으로 저장한다", async () => {
    const zip = await uploadAttachment("pg1", file("data.zip", "application/zip"));
    expect(zip.contentType).toBe("application/octet-stream");
    // 오디오 전용 WebM도 컨테이너만으로는 구분할 수 없어 서버는 video/webm으로 저장한다(계약 §3)
    const webm = await uploadAttachment("pg1", file("voice.webm", "audio/webm"));
    expect(webm.contentType).toBe("video/webm");
    const mp4 = await uploadAttachment("pg1", file("clip.mp4", "video/mp4"));
    expect(mp4.contentType).toBe("video/mp4");
  });

  it("인라인은 허용 형식만 — 아니면 서버와 같은 문구로 거부, 내려받기는 형식과 무관", async () => {
    const clip = await uploadAttachment("pg1", file("clip.mp4", "video/mp4", [9, 9]));
    const zip = await uploadAttachment("pg1", file("data.zip", "application/zip", [7]));
    expect((await fetchInlineAttachment(clip.id)).size).toBe(2);
    await expect(fetchInlineAttachment(zip.id)).rejects.toThrow("인라인 표시를 허용하지 않는 첨부 형식입니다");
    expect((await fetchAttachmentContent(zip.id)).size).toBe(1);
  });

  it("같은 이름으로 다시 올리면 같은 id의 새 버전이다(pending 제외)", async () => {
    const first = await uploadAttachment("pg1", file("a.txt", "text/plain"));
    const second = await uploadAttachment("pg1", file("a.txt", "text/plain", [1, 2, 3, 4]));
    expect(second.id).toBe(first.id);
    expect(second.version).toBe(2);
    expect(second.sizeBytes).toBe(4);
    const pending = await uploadAttachment("pg1", file("a.txt", "text/plain"), { pending: true });
    expect(pending.id).not.toBe(first.id);
  });

  it("확정은 본문이 인라인 경로로 참조하는 pending만 받는다(서버 confirm 규칙)", async () => {
    const pending = await uploadAttachment("pg1", file("x.png", "image/png"), { pending: true });
    await expect(confirmAttachments("pg1", [pending.id])).rejects.toThrow("본문에서 참조하지 않는 첨부는 확정할 수 없습니다");
    const page = (await getPage("pg1"))!;
    await updatePage("pg1", { title: page.title, body: `${page.body}\n\n![x](/api/wiki/attachments/${pending.id}/inline)` });
    await expect(confirmAttachments("pg1", [pending.id])).resolves.toBeUndefined();
  });

  it("지우면 목록·내용 모두 사라진다", async () => {
    const a = await uploadAttachment("pg1", file("a.txt", "text/plain"));
    await deleteAttachment(a.id);
    expect(await listAttachments("pg1")).toEqual([]);
    await expect(fetchAttachmentContent(a.id)).rejects.toThrow();
  });

  it("목업은 스트리밍 주소가 없다 — 화면은 인증 fetch 경로(Blob)를 쓴다", () => {
    expect(attachmentStreamUrl("1")).toBeNull();
  });
});
