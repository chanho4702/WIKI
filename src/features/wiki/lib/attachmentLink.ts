// 본문 첨부 링크 인식 — 파일 칩·동영상/오디오 인라인(N9)의 단일 규칙.
// 보기 렌더(MarkdownView)·편집기 칩 데코레이션·첨부 목록의 "본문에서 사용 중"이 모두 이 파일만 본다.
//
// 저장 포맷은 바뀌지 않는다: 본문에는 일반 마크다운 링크 `[파일명](/api/wiki/attachments/{id})`가 남고
// 화면이 그 링크를 칩으로 **승격**만 한다(W3 ALM 스마트 링크와 같은 방식). 이관·md 가져오기가 이미
// 이 내려받기 경로로 비이미지 첨부를 걸어 두므로(wiki-backend AttachmentReferences.downloadUrl) 같은 규칙을 탄다.

/** 칩으로 승격하는 정규 경로 — 호스트·인스턴스 접두사 없는 저장형만(`/inline`은 예전 저장형 호환). */
const ATTACHMENT_HREF = /^\/api\/wiki\/attachments\/(\d+)(?:\/inline)?$/;

export function attachmentLinkFromHref(href: string | null | undefined): { id: string } | null {
  const hit = ATTACHMENT_HREF.exec(href ?? "");
  return hit ? { id: hit[1] } : null;
}

/** 편집기가 비이미지 첨부를 본문에 넣을 때 쓰는 저장형(내려받기 경로). */
export function attachmentDownloadHref(id: string): string {
  return `/api/wiki/attachments/${id}`;
}

/** 이미지(`![`)가 아닌 링크의 첨부 id — 화면이 메타데이터를 한 번에 조회하는 데 쓴다. */
const LINK_CANDIDATE = /(!?)\[[^\]]*\]\((\/api\/wiki\/attachments\/\d+(?:\/inline)?)\)/g;

export function collectAttachmentLinkIds(markdown: string): string[] {
  if (!markdown.includes("/api/wiki/attachments/")) return [];
  const ids = new Set<string>();
  for (const match of markdown.matchAll(LINK_CANDIDATE)) {
    if (match[1] === "!") continue;
    const hit = attachmentLinkFromHref(match[2]);
    if (hit) ids.add(hit.id);
  }
  return [...ids];
}

/** 본문이 이 첨부를 (이미지든 링크든) 참조하는가 — 숫자 경계를 지킨다(1 ≠ 12). */
export function bodyReferencesAttachment(body: string, id: string): boolean {
  return new RegExp(`/api/wiki/attachments/${id}(?:/inline)?(?!\\d)`).test(body);
}

/**
 * 보기 화면에서 재생하는 형식 — wiki-backend 인라인 허용 목록(wave1206 계약 §3)과 같다.
 * 판정 근거는 서버가 바이트 스니핑으로 저장한 contentType이다(파일명·브라우저 MIME이 아니다).
 */
const INLINE_VIDEO = new Set(["video/mp4", "video/webm"]);
const INLINE_AUDIO = new Set(["audio/mpeg", "audio/ogg", "audio/wav", "audio/mp4", "audio/webm"]);

export function inlineMediaKind(contentType: string | null | undefined): "video" | "audio" | null {
  if (!contentType) return null;
  if (INLINE_VIDEO.has(contentType)) return "video";
  if (INLINE_AUDIO.has(contentType)) return "audio";
  return null;
}

/** 칩 아이콘 종류 — 값은 아이콘+텍스트로 보인다(파일명이 텍스트다). */
export type FileKind =
  | "document"
  | "spreadsheet"
  | "presentation"
  | "archive"
  | "image"
  | "video"
  | "audio"
  | "code"
  | "file";

const EXTENSION_KIND: Record<string, FileKind> = {
  pdf: "document", doc: "document", docx: "document", hwp: "document", hwpx: "document", txt: "document",
  md: "document", rtf: "document", odt: "document",
  xls: "spreadsheet", xlsx: "spreadsheet", csv: "spreadsheet", ods: "spreadsheet", tsv: "spreadsheet",
  ppt: "presentation", pptx: "presentation", key: "presentation", odp: "presentation",
  zip: "archive", "7z": "archive", rar: "archive", tar: "archive", gz: "archive", tgz: "archive", bz2: "archive",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image", bmp: "image",
  mp4: "video", webm: "video", mov: "video", mkv: "video", avi: "video", m4v: "video",
  mp3: "audio", wav: "audio", ogg: "audio", m4a: "audio", flac: "audio", aac: "audio", oga: "audio",
  js: "code", ts: "code", tsx: "code", jsx: "code", java: "code", py: "code", json: "code", xml: "code",
  yml: "code", yaml: "code", sql: "code", sh: "code", html: "code", css: "code", kt: "code", go: "code",
};

export function fileKindOf(contentType: string | null | undefined, filename: string): FileKind {
  const type = contentType ?? "";
  if (type === "application/pdf") return "document";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  const dot = filename.lastIndexOf(".");
  const ext = dot >= 0 ? filename.slice(dot + 1).toLowerCase() : "";
  return EXTENSION_KIND[ext] ?? "file";
}

/** 한국어 접근성 이름에 붙는 종류 이름 — 스크린리더가 "파일 보고서.pdf, 1.2 MB, 내려받기"로 읽는다. */
export const FILE_KIND_LABEL: Record<FileKind, string> = {
  document: "문서",
  spreadsheet: "스프레드시트",
  presentation: "프레젠테이션",
  archive: "압축 파일",
  image: "이미지",
  video: "동영상",
  audio: "오디오",
  code: "코드",
  file: "파일",
};

/** 1.2 MB처럼 사람이 읽는 크기. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}
