// 첨부파일 목업(N9) — 서버(wiki-backend AttachmentService)와 같은 규칙으로 동작한다.
// 메타데이터는 저장소(`WikiData.attachments`)에, 파일 내용은 **메모리**에만 둔다 — localStorage는 용량이
// 작아 동영상 한 개도 못 담는다. 새로고침하면 내용만 사라지고(목록에는 남음) 열 때 오류 문구가 보인다.
import type { Attachment, AttachmentUploadOptions, AttachmentVersion, ListSlice, SliceQuery } from "../types";
import { clone, load, persist } from "./db";
import { mockSlice } from "./listing";

/**
 * 서버 스니핑 결과를 흉내 낸다 — 목업은 바이트를 읽지 않고 브라우저 MIME을 믿되, 서버가 낼 수 있는
 * 값으로만 접는다(wave1206 계약 §3). 그 밖은 서버처럼 application/octet-stream(내려받기 전용)이다.
 */
const SNIFFABLE = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf",
  "video/mp4", "video/webm", "audio/mpeg", "audio/ogg", "audio/wav", "audio/mp4",
]);
const ALIASES: Record<string, string> = {
  "audio/webm": "video/webm", // 컨테이너만으로는 오디오 전용 WebM을 구분할 수 없다(서버와 같음)
  "audio/mp3": "audio/mpeg",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-m4a": "audio/mp4",
};
const SAFE_INLINE = new Set([...SNIFFABLE, "audio/webm"]);

function sniff(file: File): string {
  const type = ALIASES[file.type] ?? file.type;
  return SNIFFABLE.has(type) ? type : "application/octet-stream";
}

/** 파일 내용 — 메모리 전용(세션 동안). 키 = 첨부 id. */
const contents = new Map<string, Blob>();

const NOT_FOUND = (id: string) => `첨부 없음: ${id}`;

function rows() {
  const data = load();
  data.attachments ??= [];
  return data.attachments;
}

function toAttachment(row: NonNullable<ReturnType<typeof load>["attachments"]>[number]): Attachment {
  const { pending: _pending, ...rest } = row;
  return clone(rest);
}

export async function listAttachments(pageId: string): Promise<Attachment[]> {
  return rows().filter((a) => a.pageId === pageId).map(toAttachment);
}

/** 첨부 한 쪽(WIKI-4) — 서버 기본 100·최대 500. */
export async function listAttachmentsSlice(pageId: string, query: SliceQuery): Promise<ListSlice<Attachment>> {
  return mockSlice(await listAttachments(pageId), query, 100, 500);
}

export async function uploadAttachment(
  pageId: string,
  file: File,
  options: AttachmentUploadOptions = {},
): Promise<Attachment> {
  if (options.signal?.aborted) throw new DOMException("업로드가 취소되었습니다.", "AbortError");
  if (!load().pages.some((p) => p.id === pageId)) throw new Error("페이지를 찾을 수 없습니다");
  options.onProgress?.(100);
  const list = rows();
  const contentType = sniff(file);
  // 같은 이름의 확정 첨부를 다시 올리면 새 버전이다(id 유지). pending은 아직 문서에 실린 파일이 아니라 제외.
  const same = options.pending
    ? undefined
    : list.find((a) => a.pageId === pageId && a.filename === file.name && !a.pending);
  if (same) {
    same.version = (same.version ?? 1) + 1;
    same.contentType = contentType;
    same.sizeBytes = file.size;
    contents.set(same.id, file);
    persist();
    return toAttachment(same);
  }
  // 본문 정규 경로(`/api/wiki/attachments/{id}`)는 숫자 id만 받는다 — 목업도 숫자로 매긴다.
  const id = String(list.reduce((max, a) => Math.max(max, Number(a.id) || 0), 0) + 1);
  const row = { id, pageId, filename: file.name, contentType, sizeBytes: file.size, version: 1, pending: options.pending === true };
  list.push(row);
  contents.set(id, file);
  persist();
  return toAttachment(row);
}

export async function confirmAttachments(pageId: string, attachmentIds: string[]): Promise<void> {
  if (!attachmentIds.length) return;
  const data = load();
  const page = data.pages.find((p) => p.id === pageId);
  if (!page) throw new Error("페이지를 찾을 수 없습니다");
  const list = rows();
  const found = attachmentIds.map((id) => list.find((a) => a.id === id));
  if (found.some((a) => !a)) throw new Error("확정할 첨부 중 존재하지 않는 항목이 있습니다");
  for (const a of found) {
    if (a!.pageId !== pageId) throw new Error("다른 페이지의 첨부는 확정할 수 없습니다");
    if (!page.body.includes(inlineAttachmentUrl(a!.id))) {
      throw new Error(`본문에서 참조하지 않는 첨부는 확정할 수 없습니다: ${a!.id}`);
    }
  }
  for (const a of found) a!.pending = false;
  persist();
}

export async function listAttachmentVersions(_id: string): Promise<AttachmentVersion[]> {
  return []; // 목업은 지난 버전 내용을 보관하지 않는다 — 화면이 빈 목록으로 조용히 접힌다
}

export async function restoreAttachmentVersion(_id: string, _version: number): Promise<Attachment> {
  throw new Error("목업 모드에서는 첨부 버전 되돌리기를 지원하지 않습니다");
}

export function attachmentVersionUrl(id: string, version: number): string {
  return `/api/wiki/attachments/${id}/versions/${version}`;
}

export function attachmentUrl(id: string): string {
  return `/api/wiki/attachments/${id}`;
}

export function inlineAttachmentUrl(id: string): string {
  return `/api/wiki/attachments/${id}/inline`;
}

export function attachmentIdFromInlineUrl(src: string): string | null {
  return /^\/api\/wiki\/attachments\/(\d+)\/inline$/.exec(src)?.[1] ?? null;
}

function contentOf(id: string): Blob {
  if (!rows().some((a) => a.id === id)) throw new Error(NOT_FOUND(id));
  const blob = contents.get(id);
  if (!blob) throw new Error("목업 첨부 내용이 없습니다 — 새로고침하면 목업 파일 내용은 사라집니다");
  return blob;
}

export async function fetchInlineAttachment(id: string, _signal?: AbortSignal): Promise<Blob> {
  const row = rows().find((a) => a.id === id);
  if (!row) throw new Error(NOT_FOUND(id));
  if (!SAFE_INLINE.has(row.contentType)) throw new Error("인라인 표시를 허용하지 않는 첨부 형식입니다");
  return contentOf(id);
}

export async function fetchAttachmentContent(id: string, _signal?: AbortSignal): Promise<Blob> {
  return contentOf(id);
}

/** 목업은 직접 열 주소가 없다(파일이 메모리에만 있다) — 화면은 Blob 경로를 쓴다. */
export function attachmentStreamUrl(_id: string): string | null {
  return null;
}

export async function deleteAttachment(id: string): Promise<void> {
  const data = load();
  data.attachments = rows().filter((a) => a.id !== id);
  contents.delete(id);
  persist();
}
