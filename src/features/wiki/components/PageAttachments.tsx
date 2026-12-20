import { useRef, useState } from "react";
import { Button, SkeletonText, useToast } from "@chanho/react";
import { Download, History, Paperclip, RotateCcw, Trash2 } from "lucide-react";
import type { Attachment, AttachmentVersion } from "../store/types";
import {
  attachmentUrl,
  attachmentVersionUrl,
  deleteAttachment,
  listAttachmentVersions,
  listAttachmentsSlice,
  restoreAttachmentVersion,
  uploadAttachment,
} from "../store/wikiStore";
import { useReadOnly } from "../lib/readOnly";
import { bodyReferencesAttachment, formatFileSize } from "../lib/attachmentLink";
import { downloadAttachment } from "./AttachmentChip";
import { SkeletonRegion } from "./WikiSkeleton";
import { useConfirm } from "../lib/useConfirm";
import { usePagedList } from "../lib/usePagedList";
import { ListMoreFooter } from "./ListMoreFooter";

/** 한 번에 읽는 첨부 수(서버 기본 100·최대 500). */
const ATTACHMENTS_PAGE = 100;

/**
 * 페이지 첨부파일(W21-3) — 컨플루언스의 첨부 탭에 해당한다.
 *
 * 지금까지 파일을 올릴 유일한 경로는 에디터의 이미지 업로드였다. 이미지가 아닌 파일(PDF·엑셀)은
 * 본문에 넣을 수 없어 애초에 올릴 방법이 없었다 — 문서 시스템으로서 큰 구멍이다.
 *
 * 본문이 참조 중인 파일을 지우면 이미지가 깨지므로, 지우기 전에 그 사실을 알린다.
 */
export function PageAttachments({ pageId, body }: { pageId: string; body: string }) {
  const readOnly = useReadOnly();
  const toast = useToast();
  // 문서를 옮겨 가면(보기 화면 재사용) 묻던 첨부 삭제를 거절로 닫는다
  const { ask, dialog: confirmDialog } = useConfirm(pageId);
  // 쪽 목록(WIKI-4) — 옛 서버는 커서 없이 전부다
  const attachments = usePagedList(
    (cursor) => listAttachmentsSlice(pageId, { cursor, limit: ATTACHMENTS_PAGE }),
    [pageId],
  );
  // 첨부를 못 읽는다고 본문 화면을 막지 않는다 — 실패는 빈 목록(올리기는 그대로 열어 둔다)
  const items = attachments.error !== null ? [] : attachments.items;
  const reload = attachments.reload;
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  /** 이력을 펼친 첨부. 목록을 그릴 때마다 전부 조회하면 안 여는 사람도 비용을 낸다. */
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [versions, setVersions] = useState<AttachmentVersion[] | null>(null);


  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) await uploadAttachment(pageId, file);
      await reload();
      toast({ title: `${files.length}개 파일을 첨부했습니다`, appearance: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const toggleHistory = async (attachment: Attachment) => {
    if (openHistory === attachment.id) {
      setOpenHistory(null);
      return;
    }
    setOpenHistory(attachment.id);
    setVersions(null);
    try {
      setVersions(await listAttachmentVersions(attachment.id));
    } catch {
      setVersions([]); // 이력을 못 읽는다고 첨부 목록을 막지 않는다
    }
  };

  const restore = async (attachment: Attachment, version: number) => {
    setBusy(true);
    try {
      await restoreAttachmentVersion(attachment.id, version);
      await reload();
      setVersions(await listAttachmentVersions(attachment.id));
      toast({ title: `v${version} 내용으로 되돌렸습니다`, appearance: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  /** 첨부 서빙은 헤더 인증뿐이라 링크를 그대로 따라가면 팀 위키에서 401이다 — 인증 fetch로 받는다(N9). */
  const download = async (event: React.MouseEvent<HTMLAnchorElement>, attachment: Attachment) => {
    event.preventDefault();
    try {
      if (!(await downloadAttachment(attachment.id, attachment.filename))) {
        window.location.assign(attachmentUrl(attachment.id)); // 익명 인스턴스 — 주소가 곧 내려받기다
      }
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    }
  };

  const remove = async (attachment: Attachment) => {
    const referenced = bodyReferencesAttachment(body, attachment.id);
    const ok = await ask({
      title: `"${attachment.filename}"을(를) 삭제할까요?`,
      description: referenced
        ? "본문에서 사용 중인 첨부입니다. 지우면 본문의 이미지·파일 칩이 깨집니다."
        : undefined,
      confirmLabel: "삭제",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteAttachment(attachment.id);
      await reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  if (items === null) return null;

  return (
    <section className="page-attachments" aria-label="첨부파일">
      {confirmDialog}
      <div className="page-attachments-head">
        <h2 className="page-attachments-title">
          <Paperclip size={16} aria-hidden="true" />
          첨부파일 {items.length > 0 ? `(${items.length}${attachments.hasMore ? "+" : ""})` : ""}
        </h2>
        {/* 읽기 전용에서는 내려받기만 남는다 — 업로드·삭제·되돌리기는 전부 쓰기다 */}
        {readOnly ? null : (
          <>
            <Button
              size="small"
              variant="subtle"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              파일 첨부
            </Button>
            <input
              ref={fileInput}
              type="file"
              multiple
              className="wiki-visually-hidden"
              aria-label="첨부할 파일 선택"
              onChange={(e) => void upload(e.target.files)}
            />
          </>
        )}
      </div>
      {items.length === 0 ? (
        <p className="page-attachments-empty">첨부된 파일이 없습니다.</p>
      ) : (
        <ul className="page-attachments-list">
          {items.map((attachment) => (
            <li key={attachment.id}>
              <a
                href={attachmentUrl(attachment.id)}
                download={attachment.filename}
                onClick={(e) => void download(e, attachment)}
              >
                <Download size={14} aria-hidden="true" />
                {attachment.filename}
              </a>
              <span className="page-attachments-meta">
                {formatFileSize(attachment.sizeBytes)}
                {/* v2 이상이면 지난 내용이 있다는 뜻 — 같은 이름으로 다시 올렸다는 유일한 신호다 */}
                {(attachment.version ?? 1) > 1 ? ` · v${attachment.version}` : ""}
                {bodyReferencesAttachment(body, attachment.id) ? " · 본문에서 사용 중" : ""}
              </span>
              {(attachment.version ?? 1) > 1 ? (
                <button
                  type="button"
                  className="page-attachments-history"
                  aria-expanded={openHistory === attachment.id}
                  aria-label={`${attachment.filename} 버전 이력`}
                  onClick={() => void toggleHistory(attachment)}
                >
                  <History size={14} aria-hidden="true" />
                </button>
              ) : null}
              {readOnly ? null : (
                <button
                  type="button"
                  className="page-attachments-remove"
                  aria-label={`${attachment.filename} 삭제`}
                  disabled={busy}
                  onClick={() => void remove(attachment)}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              )}

              {openHistory === attachment.id ? (
                versions === null ? (
                  <SkeletonRegion label="이력 불러오는 중" as="span" className="page-attachments-versions">
                    <SkeletonText lines={2} width="60%" />
                  </SkeletonRegion>
                ) : versions.length === 0 ? (
                  <span className="page-attachments-versions">지난 버전이 없습니다.</span>
                ) : (
                  <ul
                    className="page-attachments-versions"
                    aria-label={`${attachment.filename} 지난 버전`}
                  >
                    {versions.map((version) => (
                      <li key={version.version}>
                        <a
                          href={attachmentVersionUrl(attachment.id, version.version)}
                          download={attachment.filename}
                        >
                          v{version.version}
                        </a>
                        <span>{formatFileSize(version.sizeBytes)}</span>
                        {version.createdAt ? (
                          <span>{new Date(version.createdAt).toLocaleDateString("ko-KR")}</span>
                        ) : null}
                        {readOnly ? null : (
                          <Button
                            size="small"
                            variant="subtle"
                            disabled={busy}
                            iconBefore={<RotateCcw size={12} aria-hidden="true" />}
                            onClick={() => void restore(attachment, version.version)}
                          >
                            되돌리기
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ListMoreFooter
        hasMore={attachments.hasMore}
        loadingMore={attachments.loadingMore}
        moreError={attachments.moreError}
        truncated={attachments.truncated}
        onMore={() => void attachments.loadMore()}
      />
    </section>
  );
}
