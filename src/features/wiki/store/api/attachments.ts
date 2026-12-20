// 첨부파일(백엔드 어댑터).
import { resolveApiPath, sharedApiFetch, sharedApiUpload } from "../apiClient";
import { extractError, toBackendId } from "../mapping";
import { READ_ONLY } from "../../lib/readOnly";
import type { Attachment, AttachmentUploadOptions, AttachmentVersion, ListSlice, SliceQuery } from "../types";
import { collectAll, json, jsonSlice, withSlice } from "./http";

interface AttDto {
  id: number;
  pageId?: number;
  filename: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256?: string | null;
  version?: number;
}

function mapAtt(d: AttDto, pageId: string): Attachment {
  return {
    id: String(d.id),
    pageId,
    filename: d.filename,
    contentType: d.contentType,
    sizeBytes: d.sizeBytes,
    checksumSha256: d.checksumSha256,
    version: d.version,
  };
}

/** 첨부 쪽 크기 상한(백엔드 AttachmentController). */
const ATTACHMENTS_MAX_LIMIT = 500;

async function attachmentSlice(path: string, pageId: string): Promise<ListSlice<Attachment>> {
  const slice = await jsonSlice<AttDto>(await sharedApiFetch(path));
  return { ...slice, items: slice.items.map((d) => mapAtt(d, pageId)) };
}

/** 전량 — 편집기·첨부 메타 훅이 쓴다. 안전 상한에서 잘리면 커서로 이어 읽는다(WIKI-4). */
export async function listAttachments(pageId: string): Promise<Attachment[]> {
  const path = `/api/wiki/pages/${toBackendId(pageId)}/attachments`;
  return collectAll((cursor) =>
    attachmentSlice(withSlice(path, cursor ? { cursor, limit: ATTACHMENTS_MAX_LIMIT } : undefined), pageId));
}

/** 첨부 한 쪽(WIKI-4) — 첨부 패널의 "더 보기". */
export async function listAttachmentsSlice(pageId: string, query: SliceQuery): Promise<ListSlice<Attachment>> {
  return attachmentSlice(withSlice(`/api/wiki/pages/${toBackendId(pageId)}/attachments`, query), pageId);
}

export async function uploadAttachment(
  pageId: string,
  file: File,
  options: AttachmentUploadOptions = {},
): Promise<Attachment> {
  const form = new FormData();
  form.append("file", file);
  const path = `/api/wiki/pages/${toBackendId(pageId)}/attachments${options.pending ? "?pending=true" : ""}`;
  // 진행률/취소가 필요한 에디터 경로는 XHR, 일반 첨부는 기존 fetch 경로를 유지한다.
  // 둘 다 Content-Type을 직접 지정하지 않아 브라우저가 multipart boundary를 채운다.
  const res = options.onProgress || options.signal
    ? await sharedApiUpload(path, form, options)
    : await sharedApiFetch(path, { method: "POST", body: form });
  return mapAtt(await json(res), pageId);
}

export async function confirmAttachments(pageId: string, attachmentIds: string[]): Promise<void> {
  if (!attachmentIds.length) return;
  await json(await sharedApiFetch(`/api/wiki/pages/${toBackendId(pageId)}/attachments/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ attachmentIds: attachmentIds.map(toBackendId) }),
  }));
}

export async function listAttachmentVersions(id: string): Promise<AttachmentVersion[]> {
  const rows = await json<Array<{
    version: number;
    contentType: string;
    sizeBytes: number;
    uploadedBy: number | string;
    createdAt: string | null;
  }>>(await sharedApiFetch(`/api/wiki/attachments/${toBackendId(id)}/versions`));
  return rows.map((r) => ({ ...r, uploadedBy: String(r.uploadedBy) }));
}

export async function restoreAttachmentVersion(id: string, version: number): Promise<Attachment> {
  const res = await sharedApiFetch(
    `/api/wiki/attachments/${toBackendId(id)}/versions/${version}/restore`, { method: "POST" });
  const dto = await json<AttDto>(res);
  return mapAtt(dto, String(dto.pageId));
}

/** 지난 버전 내려받기 — 인증이 필요한 경로라 화면이 fetch로 받아 저장한다. */
export function attachmentVersionUrl(id: string, version: number): string {
  // 브라우저가 직접 여는 주소다 — 인스턴스별 접두사(공개 문서=/api/docs)를 fetch 경로와 같게 맞춘다.
  return `${import.meta.env.VITE_API_BASE ?? ""}${resolveApiPath(`/api/wiki/attachments/${toBackendId(id)}/versions/${version}`)}`;
}

/* ── 별표·최근 방문(W23) ─────────────────────────────────── */

export function attachmentUrl(id: string): string {
  return `${import.meta.env.VITE_API_BASE ?? ""}${resolveApiPath(`/api/wiki/attachments/${toBackendId(id)}`)}`;
}

/**
 * 본문에 저장하는 durable 내부 참조. 절대 host·presigned URL을 저장하지 않는다.
 * 인스턴스별 접두사도 **적용하지 않는다** — 본문에 박히는 값이라 배포 경로가 바뀌면 과거 문서가
 * 전부 깨진다. 실제 요청은 fetchInlineAttachment가 apiClient를 거치며 접두사를 붙인다.
 */
export function inlineAttachmentUrl(id: string): string {
  return `/api/wiki/attachments/${toBackendId(id)}/inline`;
}

export function attachmentIdFromInlineUrl(src: string): string | null {
  return /^\/api\/wiki\/attachments\/(\d+)\/inline$/.exec(src)?.[1] ?? null;
}

/** 메모리 AT를 붙여 받은 뒤 화면이 Blob URL로 변환한다. `<img src>` 직접 호출은 인증되지 않는다. */
export async function fetchInlineAttachment(id: string, signal?: AbortSignal): Promise<Blob> {
  const res = await sharedApiFetch(`/api/wiki/attachments/${toBackendId(id)}/inline`, { signal });
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw new Error(extractError(res.status, body));
  }
  return res.blob();
}

/**
 * 내려받기 경로를 인증 fetch로 받는다(N9 파일 칩). 첨부 서빙은 `Authorization` 헤더 인증만 있어서
 * (쿠키·서명 URL 없음, wave1206 계약 §2) `<a href download>`를 그대로 누르면 팀 위키에서는 401이다.
 */
export async function fetchAttachmentContent(id: string, signal?: AbortSignal): Promise<Blob> {
  const res = await sharedApiFetch(`/api/wiki/attachments/${toBackendId(id)}`, { signal });
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw new Error(extractError(res.status, body));
  }
  return res.blob();
}

/**
 * 미디어 요소(`<video>`·`<audio>`)가 **직접** 열 수 있는 인라인 주소 — 로그인이 없는 공개 문서
 * 인스턴스에서만 준다. 거기서는 브라우저가 Range(206)로 필요한 만큼만 받는다. 로그인하는 팀 위키는
 * 미디어 요소가 Authorization을 싣지 못하므로 null이고, 화면은 인증 fetch(Blob) 경로로 간다.
 */
export function attachmentStreamUrl(id: string): string | null {
  if (!READ_ONLY) return null;
  return `${import.meta.env.VITE_API_BASE ?? ""}${resolveApiPath(`/api/wiki/attachments/${toBackendId(id)}/inline`)}`;
}

export async function deleteAttachment(id: string): Promise<void> {
  await json(await sharedApiFetch(`/api/wiki/attachments/${toBackendId(id)}`, { method: "DELETE" }));
}
