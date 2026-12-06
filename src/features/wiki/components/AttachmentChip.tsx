import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { Skeleton } from "@chanho/react";
import type { Attachment } from "../store/types";
import { SkeletonRegion } from "./WikiSkeleton";
import {
  attachmentStreamUrl,
  attachmentUrl,
  fetchAttachmentContent,
  fetchInlineAttachment,
} from "../store/wikiStore";
import {
  FILE_KIND_LABEL,
  fileKindOf,
  formatFileSize,
  inlineMediaKind,
  type FileKind,
} from "../lib/attachmentLink";

/**
 * 본문 첨부 칩·미디어(N9). 저장은 일반 마크다운 링크 `[파일명](/api/wiki/attachments/{id})`이고 여기서는
 * 보기 표현만 바꾼다(W3 ALM 스마트 링크와 같은 "링크 승격").
 *
 * 모양 근거: 컨플루언스 인라인 파일(Atlaskit media-inline — 파일 형식 아이콘 + 파일명, 본문 줄 안)에
 * 노션 파일 블록의 회색 크기 표기를 더했다. 칩은 그 자체가 내려받기 링크다.
 */

/** 본문의 첨부 메타데이터(id → 첨부) — MarkdownView가 본문 단위로 한 번 조회해 내려준다. */
export const AttachmentMetaContext = createContext<ReadonlyMap<string, Attachment>>(new Map());

/**
 * 인증이 필요한 설치에서 미디어를 Blob으로 받는 상한. 첨부 서빙이 헤더 인증뿐이라(wave1206 계약 §2)
 * `<video src>`가 직접 스트리밍할 수 없고, 파일 전체를 메모리로 받아야 한다. 이 크기를 넘으면 재생기를
 * 띄우지 않고 칩(내려받기)으로 남긴다. 공개 문서 인스턴스는 익명 스트리밍이라 상한이 없다.
 */
export const MEDIA_BLOB_MAX_BYTES = 50 * 1024 * 1024;

const KIND_ICON: Record<FileKind, LucideIcon> = {
  document: FileText,
  spreadsheet: FileSpreadsheet,
  presentation: Presentation,
  archive: FileArchive,
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  code: FileCode,
  file: FileIcon,
};

/** 링크 글자(작성자가 쓴 파일명)를 문자열로 — 접근성 이름·내려받기 파일명의 폴백이다. */
function textOf(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(textOf).join("");
  return "";
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // 클릭이 내려받기를 시작한 뒤에 놓는다 — 바로 놓으면 일부 브라우저가 빈 파일을 받는다
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * 첨부 하나를 내려받는다 — 익명 인스턴스면 false(호출자가 링크 기본 동작에 맡긴다), 아니면 인증 fetch로
 * 받아 저장하고 true. 실패는 던진다(호출자가 문구를 보인다).
 */
export async function downloadAttachment(id: string, filename: string): Promise<boolean> {
  if (attachmentStreamUrl(id) !== null) return false;
  saveBlob(await fetchAttachmentContent(id), filename);
  return true;
}

export function AttachmentChip({ id, children }: { id: string; children?: ReactNode }) {
  const meta = useContext(AttachmentMetaContext).get(id);
  const label = textOf(children).trim();
  const filename = meta?.filename ?? (label || `첨부 ${id}`);
  const kind = fileKindOf(meta?.contentType, filename);
  const Icon = KIND_ICON[kind];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onClick = async (event: MouseEvent<HTMLAnchorElement>) => {
    // 익명 인스턴스(공개 문서)는 링크를 그대로 따라가면 된다. 로그인하는 위키·목업은 인증 fetch로 받는다.
    if (attachmentStreamUrl(id) !== null) return;
    // 칩 글자에 걸린 인라인 댓글 하이라이트를 누른 것이면 대화 상자만 연다(내려받기 아님)
    const onHighlight = (event.target as HTMLElement | null)?.closest?.("mark[data-comment-id]");
    event.preventDefault();
    if (onHighlight) return;
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await downloadAttachment(id, filename);
    } catch (e) {
      setError(e instanceof Error ? e.message : "파일을 내려받지 못했습니다");
    } finally {
      setBusy(false);
    }
  };

  const size = meta ? formatFileSize(meta.sizeBytes) : null;
  return (
    <>
      <a
        className="attachment-chip"
        href={attachmentUrl(id)}
        download={filename}
        data-attachment-id={id}
        data-kind={kind}
        aria-busy={busy || undefined}
        aria-label={`${FILE_KIND_LABEL[kind]} ${filename}${size ? `, ${size}` : ""}, 내려받기`}
        title={filename}
        onClick={(e) => void onClick(e)}
      >
        <span className="attachment-chip__icon" aria-hidden="true">
          <Icon size={16} />
        </span>
        <span className="attachment-chip__name">{children ?? filename}</span>
        {/* 크기는 조회가 끝나야 생기는 글자다 — 인라인 댓글 앵커 텍스트에서 뺀다(ALM 스마트 링크와 같은 규칙) */}
        {size ? (
          <span className="attachment-chip__size" data-anchor-ignore="">
            {" "}
            {size}
          </span>
        ) : null}
      </a>
      {error ? (
        <span className="attachment-chip__error" role="alert" data-anchor-ignore="">
          {" "}
          {error}
        </span>
      ) : null}
    </>
  );
}

/** 화면 근처에 오면 true — 문서를 여는 것만으로 본문 안의 모든 동영상을 받지 않는다. */
function useNearViewport(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (near || !ref.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "200px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near, ref]);
  return near;
}

type MediaSource =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; src: string }
  | { state: "error"; message: string }
  | { state: "tooLarge" };

/**
 * 동영상·오디오 인라인 재생(N9) — 서버가 인라인을 허용한 형식(contentType)만 온다.
 * 재생기 아래에 같은 칩을 캡션으로 둔다: 파일명 글자가 본문에 남아야 인라인 댓글 앵커가 메타 조회
 * 전후로 같고, 내려받기 경로도 그대로다. 자동 재생은 하지 않는다(WCAG 1.4.2).
 */
export function AttachmentMedia({
  id,
  meta,
  kind,
  children,
}: {
  id: string;
  meta: Attachment;
  kind: "video" | "audio";
  children?: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNearViewport(ref);
  const stream = attachmentStreamUrl(id);
  const tooLarge = !stream && meta.sizeBytes > MEDIA_BLOB_MAX_BYTES;
  const [source, setSource] = useState<MediaSource>(() =>
    stream ? { state: "ready", src: stream } : tooLarge ? { state: "tooLarge" } : { state: "idle" });

  useEffect(() => {
    if (stream) {
      setSource({ state: "ready", src: stream });
      return;
    }
    if (tooLarge) {
      setSource({ state: "tooLarge" });
      return;
    }
    if (!near) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    setSource({ state: "loading" });
    void fetchInlineAttachment(id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSource({ state: "ready", src: objectUrl });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setSource({ state: "error", message: e instanceof Error ? e.message : "미디어를 불러오지 못했습니다" });
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, near, stream, tooLarge]);

  const kindLabel = kind === "video" ? "동영상" : "오디오";
  // 받침에 맞춘 조사 — 동영상을/은, 오디오를/는
  const [eul, eun] = kind === "video" ? ["을", "은"] : ["를", "는"];
  const label = `${kindLabel}: ${meta.filename}`;
  return (
    <span className={`attachment-media attachment-media--${kind}`} ref={ref} data-attachment-id={id}>
      {source.state === "ready" ? (
        kind === "video" ? (
          <video className="attachment-media__player" src={source.src} controls preload="metadata" aria-label={label}>
            {kindLabel}{eul} 재생할 수 없는 브라우저입니다.
          </video>
        ) : (
          <audio className="attachment-media__player" src={source.src} controls preload="metadata" aria-label={label}>
            {kindLabel}{eul} 재생할 수 없는 브라우저입니다.
          </audio>
        )
      ) : source.state === "error" ? (
        <span className="attachment-media__notice" role="alert" data-anchor-ignore="">
          {kindLabel}{eul} 불러오지 못했습니다 — {source.message}
        </span>
      ) : source.state === "tooLarge" ? (
        <span className="attachment-media__notice" data-anchor-ignore="">
          {formatFileSize(MEDIA_BLOB_MAX_BYTES)}보다 큰 {kindLabel}{eun} 미리 재생하지 않습니다 — 내려받아 재생하세요.
        </span>
      ) : (
        <span data-anchor-ignore="">
          <SkeletonRegion label={`${kindLabel} 불러오는 중`} as="span" className="attachment-media__loading">
            <Skeleton width="100%" height={kind === "video" ? 180 : 40} radius="medium" />
          </SkeletonRegion>
        </span>
      )}
      <span className="attachment-media__caption">
        <AttachmentChip id={id}>{children}</AttachmentChip>
      </span>
    </span>
  );
}

/** 첨부 링크 하나의 보기 — 재생 가능한 형식이면 재생기, 아니면 칩. 형식을 모르면(메타 없음) 칩이다. */
export function AttachmentLink({ id, children }: { id: string; children?: ReactNode }) {
  const meta = useContext(AttachmentMetaContext).get(id);
  const media = meta ? inlineMediaKind(meta.contentType) : null;
  if (meta && media) return <AttachmentMedia id={id} meta={meta} kind={media}>{children}</AttachmentMedia>;
  return <AttachmentChip id={id}>{children}</AttachmentChip>;
}
