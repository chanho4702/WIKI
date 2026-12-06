import { useEffect, useRef, useState } from "react";
import type { Attachment } from "../store/types";
import { listAttachments } from "../store/wikiStore";

const EMPTY: ReadonlyMap<string, Attachment> = new Map();

/**
 * 본문 첨부 칩의 메타데이터(파일명·크기·형식) — 그 문서의 첨부 목록을 **본문 단위로 한 번** 읽는다
 * (칩마다 조회하면 요청 폭포). 첨부 id 단건 메타 API가 없어 문서 목록이 근거다.
 *
 * - 첨부 링크가 없거나 pageId를 모르면(내보내기·발췌·미리보기) 조회하지 않는다 — 칩은 링크 글자로 그린다.
 * - 본문이 바뀌어 모르는 id가 생기면 다시 읽는다(편집 직후 새 업로드). 이미 다 아는 id면 다시 묻지 않는다.
 * - 실패는 조용히 빈 맵이다 — 칩은 장식이라 메타 없이도 내려받기가 된다(ALM 카드 훅과 같은 정책).
 *
 * `beforeChange`는 결과를 반영하기 **직전**에 부른다 — 인라인 댓글 하이라이트가 칩 텍스트를 감싼 채로
 * React가 노드를 바꾸면 본문이 내려간다(W3 리뷰 I1 실측, MarkdownView 주석).
 */
export function useAttachmentMeta(
  pageId: string | undefined,
  ids: readonly string[],
  options: { beforeChange?: () => void } = {},
): ReadonlyMap<string, Attachment> {
  const [meta, setMeta] = useState<ReadonlyMap<string, Attachment>>(EMPTY);
  const beforeChange = useRef(options.beforeChange);
  beforeChange.current = options.beforeChange;
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const key = ids.length && pageId ? `${pageId}\u0000${[...ids].sort().join(",")}` : "";

  useEffect(() => {
    if (!key || !pageId) return;
    if (ids.every((id) => metaRef.current.has(id))) return;
    let cancelled = false;
    void listAttachments(pageId)
      .then((list) => {
        if (cancelled) return;
        beforeChange.current?.();
        setMeta(new Map(list.map((a) => [a.id, a])));
      })
      .catch(() => {
        // 메타를 못 읽어도 칩은 링크 글자로 남고 내려받기는 된다
      });
    return () => {
      cancelled = true;
    };
    // ids는 key에 접혀 있다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pageId]);

  return key ? meta : EMPTY;
}
