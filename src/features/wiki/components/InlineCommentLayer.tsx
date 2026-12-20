import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { Avatar, Button, ConfirmDialog, useToast } from "@chanho/react";
import { Check, MessageSquare, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import type { Comment, CommentAnchor, CommentThreadPage, User } from "../store/types";
import {
  addComment,
  deleteComment,
  getCurrentUser,
  listCommentThreads,
  setCommentResolved,
  updateComment,
} from "../store/wikiStore";
import { anchorFromSelection, applyHighlights, clearHighlights } from "../lib/inlineAnchors";
import { formatCommentTime } from "./CommentSection";
import { useReadOnly } from "../lib/readOnly";
import { PersonLink } from "./PersonLink";
import { CommentField } from "./CommentField";
import { MarkdownView } from "./MarkdownView";

/**
 * 인라인 댓글(W23) — 컨플루언스식 본문 하이라이트 대화.
 *
 * 본문에는 **댓글이 달렸다는 것만** 보인다: 배경색 + 밑줄 + 끝의 말풍선. 대화 내용은 그 줄
 * 오른쪽에 뜨는 상자에서 읽고 이어간다. 이전에는 스레드 목록을 본문 아래에 통째로 펼쳐 놨는데,
 * 인용문이 본문과 떨어져 있어 "어느 문장 얘기인지"가 매번 사라졌다.
 *
 * 본문이 바뀌어 인용 구간을 못 찾으면 스레드를 지우지 않는다 — 하이라이트가 사라진 대신 아래
 * 목록에 "위치 없음"으로 남긴다. 대화가 편집 한 번에 사라지는 쪽이 훨씬 나쁘다.
 */

/** 상자를 띄울 대상. 새 댓글은 아직 id가 없어 앵커로만 잡힌다. */
type Target =
  | { kind: "thread"; threadId: string }
  | { kind: "compose"; anchor: CommentAnchor };

interface Placement {
  /** 스코프 상단 기준 구간의 위쪽 — 넓은 화면에서 상자를 이 높이에 맞춘다. */
  top: number;
  /** 구간의 아래쪽 — 좁은 화면에서는 줄 바로 밑에 상자를 편다. */
  below: number;
}

/** 인라인 스레드를 읽는 쪽 크기(서버 상한). 하이라이트는 본문 전체에 칠해야 하므로 끝까지 잇는다. */
const INLINE_PAGE = 100;

export function InlineCommentLayer({
  pageId,
  body,
  users,
  bodyRef,
  decorations = 0,
}: {
  pageId: string;
  /** 본문이 바뀌면 하이라이트를 다시 계산하기 위한 의존값. */
  body: string;
  users: User[];
  bodyRef: RefObject<HTMLElement | null>;
  /**
   * 본문 비동기 장식(ALM 스마트 링크 카드)의 판 번호. 바뀌면 다시 칠한다 — 장식이 붙을 때 MarkdownView가
   * 하이라이트를 걷어 내기 때문이다(앵커 텍스트 자체는 장식과 무관하다, `data-anchor-ignore`).
   */
  decorations?: number;
}) {
  const readOnly = useReadOnly();
  const toast = useToast();
  const [comments, setComments] = useState<Comment[]>([]);
  /** 읽기 실패 — 읽어 둔 스레드는 지우지 않고(본문 하이라이트 유지) 실패 사실만 알린다 */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [locatedIds, setLocatedIds] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<Target | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; anchor: CommentAnchor } | null>(null);
  const [draft, setDraft] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const [busy, setBusy] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const [me, setMe] = useState<User | null>(null);
  /** 고치는 중인 댓글(WIKI-4) — 본인 댓글만. 서버가 최종 판정한다(본인만 수정, 삭제는 본인·스페이스 관리자). */
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Comment | null>(null);

  useEffect(() => {
    // 익명(읽기 전용) 인스턴스는 /api/me를 부르지 않는다 — CommentSection과 같은 규칙
    if (readOnly) return;
    void getCurrentUser()
      .then(setMe)
      .catch(() => setMe(null));
  }, [readOnly]);

  /** 문서가 바뀐 뒤 늦게 도착한 이전 문서의 스레드를 칠하지 않게 */
  const loadedFor = useRef(pageId);

  /**
   * 인라인 스레드만 읽는다(하단 댓글은 CommentSection 몫) — 예전에는 두 컴포넌트가 같은 전량 목록을
   * 따로 받아 각자 걸렀다. 하이라이트는 본문 전체에 칠해야 하므로 쪽을 끝까지 잇는다.
   */
  const reload = useCallback(async () => {
    const switched = loadedFor.current !== pageId;
    loadedFor.current = pageId;
    if (switched) {
      setComments([]);
      setLoadError(null);
    }
    try {
      const all: Comment[] = [];
      const seenCursors = new Set<string>();
      let before: string | null = null;
      do {
        const page: CommentThreadPage = await listCommentThreads(pageId, { kind: "inline", before, limit: INLINE_PAGE });
        if (loadedFor.current !== pageId) return;
        all.push(...page.comments);
        before = page.nextBefore;
        // 커서가 제자리면(서버 결함) 끝없이 돌지 않는다 — 읽은 만큼으로 끝낸다
        if (before !== null && seenCursors.has(before)) break;
        if (before !== null) seenCursors.add(before);
      } while (before !== null);
      setComments(all);
      setLoadError(null);
    } catch (e) {
      // 일부만 읽혔어도 반쯤 칠한 본문을 만들지 않는다 — 이전 상태를 그대로 두고 실패를 알린다.
      // 본문 자체는 막지 않는다(인라인 댓글을 못 읽는다고 문서를 못 읽으면 안 된다).
      if (loadedFor.current === pageId) setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [pageId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const threads = comments.filter((c) => c.anchorType === "inline" && c.parentId === null);
  const repliesOf = (threadId: string) => comments.filter((c) => c.parentId === threadId);
  const openThreads = threads.filter((t) => !t.resolvedAt);
  const resolvedThreads = threads.filter((t) => t.resolvedAt);
  const orphans = openThreads.filter((t) => !locatedIds.has(t.id));

  // 해결되지 않은 스레드만 본문에 칠한다 — 끝난 대화까지 칠하면 본문이 읽히지 않는다.
  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    const roots = comments.filter((c) => c.anchorType === "inline" && c.parentId === null);
    setLocatedIds(
      applyHighlights(
        container,
        roots
          .filter((t) => !t.resolvedAt && t.anchorQuote)
          .map((t) => ({
            id: t.id,
            quote: t.anchorQuote as string,
            occurrence: t.anchorOccurrence ?? 0,
            replyCount: comments.filter((c) => c.parentId === t.id).length,
          })),
      ),
    );
    return () => {
      clearHighlights(container);
    };
    // threads/replies는 comments에서 파생된다 — 의존은 원본 하나로 충분하다.
  }, [comments, body, bodyRef, decorations]);

  /**
   * 구간의 위치를 스코프(=본문을 감싼 `.inline-comment-scope`) 기준 오프셋으로 잰다.
   *
   * 상자의 containing block이 그 스코프인데 본문 div가 첫 자식이라 두 요소의 상단이 같다 —
   * 본문 rect를 기준으로 삼아도 어긋나지 않는다.
   */
  const measure = useCallback(
    (element: Element | null): Placement | null => {
      const container = bodyRef.current;
      if (!container || !element) return null;
      const base = container.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      return { top: rect.top - base.top, below: rect.bottom - base.top };
    },
    [bodyRef],
  );

  const openThread = useCallback(
    (threadId: string, element: Element | null) => {
      setMenu(null);
      setDraft("");
      setPlacement(measure(element));
      setTarget({ kind: "thread", threadId });
      // 목록에서 열었을 때는 구간이 화면 밖일 수 있다 — 어느 문장인지 보여야 대화가 읽힌다.
      element?.scrollIntoView({ block: "center", behavior: "smooth" });
    },
    [measure],
  );

  // 하이라이트를 누르면 그 줄 옆에서 대화가 열린다.
  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    const markOf = (e: Event) =>
      (e.target as HTMLElement | null)?.closest?.("mark[data-comment-id]") ?? null;
    const onClick = (e: MouseEvent) => {
      const mark = markOf(e);
      if (!mark) return;
      e.preventDefault();
      openThread((mark as HTMLElement).dataset.commentId as string, mark);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const mark = markOf(e);
      if (!mark) return;
      e.preventDefault();
      openThread((mark as HTMLElement).dataset.commentId as string, mark);
    };
    container.addEventListener("click", onClick);
    container.addEventListener("keydown", onKeyDown);
    return () => {
      container.removeEventListener("click", onClick);
      container.removeEventListener("keydown", onKeyDown);
    };
  }, [bodyRef, openThread]);

  /**
   * 본문을 고르고 우클릭하면 "댓글 달기"가 뜬다.
   *
   * 고른 구간이 없으면 브라우저 기본 메뉴를 그대로 둔다 — 댓글과 무관한 우클릭까지 뺏으면
   * 링크 복사 같은 일상 동작이 막힌다.
   */
  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    const onContextMenu = (e: MouseEvent) => {
      const anchor = anchorFromSelection(container);
      if (!anchor) return;
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY, anchor });
    };
    container.addEventListener("contextmenu", onContextMenu);
    return () => container.removeEventListener("contextmenu", onContextMenu);
  }, [bodyRef]);

  // 메뉴는 바깥을 누르거나 Esc면 닫힌다.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (target) draftRef.current?.focus();
  }, [target]);

  const startCompose = () => {
    if (!menu) return;
    // 아직 mark가 없으니 선택을 품은 요소로 높이를 맞춘다 — Range 자체는 rect를 못 주는
    // 환경이 있고(jsdom), 어차피 상자를 붙일 곳은 그 줄이지 글자 구간이 아니다.
    const selection = window.getSelection();
    const node = selection?.rangeCount ? selection.getRangeAt(0).commonAncestorContainer : null;
    const element = node instanceof Element ? node : (node?.parentElement ?? null);
    setPlacement(measure(element));
    setTarget({ kind: "compose", anchor: menu.anchor });
    setDraft("");
    setMenu(null);
  };

  const close = () => {
    setTarget(null);
    setDraft("");
    setEditing(null);
  };

  const saveEdit = async () => {
    if (!editing || !editing.draft.trim()) return;
    setBusy(true);
    try {
      await updateComment(editing.id, editing.draft.trim());
      setEditing(null);
      await reload();
      toast({ title: "댓글을 수정했습니다", appearance: "success" });
    } catch (e) {
      toast({ title: "댓글 수정 실패", description: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const doomed = pendingDelete;
    setBusy(true);
    try {
      await deleteComment(doomed.id);
      setPendingDelete(null);
      // 스레드 첫 댓글을 지우면 답글까지 사라진다 — 열어 둔 상자도 닫는다
      if (doomed.parentId === null && target?.kind === "thread" && target.threadId === doomed.id) close();
      await reload();
      toast({ title: "댓글을 삭제했습니다", appearance: "success" });
    } catch (e) {
      toast({ title: "댓글 삭제 실패", description: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!target || !draft.trim()) return;
    setBusy(true);
    try {
      if (target.kind === "compose") {
        await addComment(pageId, draft.trim(), null, target.anchor);
        setTarget(null);
      } else {
        await addComment(pageId, draft.trim(), target.threadId);
      }
      setDraft("");
      await reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const toggleResolved = async (thread: Comment) => {
    setBusy(true);
    try {
      await setCommentResolved(thread.id, !thread.resolvedAt);
      if (target?.kind === "thread" && target.threadId === thread.id) setTarget(null);
      await reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (comment: Comment) =>
    users.find((u) => u.id === comment.authorId)?.name ?? comment.authorName ?? "알 수 없음";

  const activeThread =
    target?.kind === "thread" ? (threads.find((t) => t.id === target.threadId) ?? null) : null;
  // 열어 둔 스레드가 해결으로 사라지면 상자도 같이 닫는다.
  const boxOpen = target?.kind === "compose" || activeThread !== null;

  const renderMessage = (comment: Comment, nested: boolean) => (
    <li key={comment.id} className={nested ? "inline-comment-message--reply" : undefined}>
      <div className="inline-comment-message-head">
        <PersonLink userId={comment.authorId} name={nameOf(comment)} className="inline-comment-author">
          <Avatar name={nameOf(comment)} color="auto" size="small" aria-hidden="true" />
          <strong>{nameOf(comment)}</strong>
        </PersonLink>
        <span>{formatCommentTime(comment.createdAt) + (comment.updatedAt ? " (수정됨)" : "")}</span>
        {!readOnly && me !== null && comment.authorId === me.id && editing?.id !== comment.id ? (
          <span className="inline-comment-message-actions">
            <Button
              size="small"
              variant="subtle"
              iconOnly
              aria-label="댓글 수정"
              disabled={busy}
              onClick={() => setEditing({ id: comment.id, draft: comment.body })}
            >
              <Pencil size={14} aria-hidden="true" />
            </Button>
            <Button
              size="small"
              variant="subtle"
              iconOnly
              aria-label="댓글 삭제"
              disabled={busy}
              onClick={() => setPendingDelete(comment)}
            >
              <Trash2 size={14} aria-hidden="true" />
            </Button>
          </span>
        ) : null}
      </div>
      {editing?.id === comment.id ? (
        <div className="inline-comment-edit">
          <CommentField
            label="댓글 수정"
            hideLabel
            value={editing.draft}
            users={users}
            autoFocus
            onChange={(next) => setEditing({ id: comment.id, draft: next })}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void saveEdit();
              }
              if (e.key === "Escape") setEditing(null);
            }}
          />
          <div className="inline-comment-box-actions">
            <Button size="small" disabled={busy || !editing.draft.trim()} onClick={() => void saveEdit()}>
              저장
            </Button>
            <Button size="small" variant="subtle" onClick={() => setEditing(null)}>
              취소
            </Button>
          </div>
        </div>
      ) : (
        <CommentBody body={comment.body} />
      )}
    </li>
  );

  return (
    <>
      {/* 선택 구간의 "댓글 달기" 메뉴 — 읽기 전용에서는 애초에 뜨지 않는다 */}
      {menu && !readOnly ? (
        <div
          className="inline-comment-menu"
          role="menu"
          style={{ top: menu.y, left: menu.x }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button type="button" role="menuitem" onMouseDown={startCompose}>
            <MessageSquare size={14} aria-hidden="true" />
            댓글 달기
          </button>
        </div>
      ) : null}

      {boxOpen ? (
        <aside
          className="inline-comment-box"
          aria-label={target?.kind === "compose" ? "본문 댓글 작성" : "본문 댓글"}
          style={
            {
              "--inline-comment-top": `${placement?.top ?? 0}px`,
              "--inline-comment-below": `${placement?.below ?? 0}px`,
            } as CSSProperties
          }
        >
          <div className="inline-comment-box-head">
            <blockquote className="inline-comment-quote">
              {target?.kind === "compose" ? target.anchor.quote : activeThread?.anchorQuote}
            </blockquote>
            <Button size="small" variant="subtle" iconOnly onClick={close} aria-label="닫기">
              <X size={14} aria-hidden="true" />
            </Button>
          </div>

          {activeThread ? (
            <ul className="inline-comment-messages">
              {renderMessage(activeThread, false)}
              {repliesOf(activeThread.id).map((reply) => renderMessage(reply, true))}
            </ul>
          ) : null}

          {readOnly ? null : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <CommentField
              textareaRef={draftRef}
              label={target?.kind === "compose" ? "선택한 구간에 댓글" : "답글"}
              value={draft}
              rows={2}
              users={users}
              onChange={setDraft}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <div className="inline-comment-box-actions">
              <Button type="submit" size="small" disabled={busy || !draft.trim()}>
                {target?.kind === "compose" ? "댓글 달기" : "답글 남기기"}
              </Button>
              {activeThread ? (
                <Button
                  type="button"
                  size="small"
                  variant="subtle"
                  disabled={busy}
                  iconBefore={<Check size={14} aria-hidden="true" />}
                  onClick={() => void toggleResolved(activeThread)}
                >
                  해결
                </Button>
              ) : null}
            </div>
          </form>
          )}
        </aside>
      ) : null}

      {/*
        본문에서 사라진 대화만 목록으로 남긴다 — 하이라이트가 유일한 진입점인데, 위치를 못 찾거나
        해결된 스레드는 하이라이트가 없어 영영 닿을 수 없게 된다.
      */}
      {loadError !== null ? (
        <p className="inline-comment-load-error" role="status">
          인라인 댓글을 불러오지 못했습니다: {loadError}{" "}
          <Button size="small" variant="subtle" onClick={() => void reload()}>
            다시 시도
          </Button>
        </p>
      ) : null}
      {orphans.length > 0 || resolvedThreads.length > 0 ? (
        <section className="inline-comment-strays" aria-label="본문에 표시되지 않는 댓글">
          {orphans.length > 0 ? (
            <ul className="inline-comment-stray-list">
              {orphans.map((thread) => (
                <li key={thread.id}>
                  <span className="inline-comment-orphan">
                    본문이 바뀌어 이 구간을 찾을 수 없습니다
                  </span>
                  <blockquote className="inline-comment-quote">{thread.anchorQuote}</blockquote>
                  <CommentBody body={thread.body} />
                  {readOnly ? null : (
                    <Button
                      size="small"
                      variant="subtle"
                      disabled={busy}
                      iconBefore={<Check size={14} aria-hidden="true" />}
                      onClick={() => void toggleResolved(thread)}
                    >
                      해결
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}

          {resolvedThreads.length > 0 ? (
            <>
              <Button size="small" variant="subtle" onClick={() => setShowResolved((v) => !v)}>
                해결된 대화 {resolvedThreads.length}개 {showResolved ? "숨기기" : "보기"}
              </Button>
              {showResolved ? (
                <ul className="inline-comment-stray-list">
                  {resolvedThreads.map((thread) => (
                    <li key={thread.id} className="inline-comment-resolved">
                      <blockquote className="inline-comment-quote">{thread.anchorQuote}</blockquote>
                      <CommentBody body={thread.body} />
                      {readOnly ? null : (
                        <Button
                          size="small"
                          variant="subtle"
                          disabled={busy}
                          iconBefore={<RotateCcw size={14} aria-hidden="true" />}
                          onClick={() => void toggleResolved(thread)}
                        >
                          다시 열기
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
      {readOnly ? null : (
        <ConfirmDialog
          open={pendingDelete !== null}
          onOpenChange={(open) => {
            if (!open) setPendingDelete(null);
          }}
          title="댓글 삭제"
          description={
            pendingDelete?.parentId === null
              ? "이 대화의 첫 댓글을 지우면 답글도 함께 삭제됩니다. 이 작업은 되돌릴 수 없습니다."
              : "댓글을 삭제합니다. 이 작업은 되돌릴 수 없습니다."
          }
          confirmLabel="삭제"
          cancelLabel="취소"
          danger
          loading={busy}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </>
  );
}

/** 댓글 본문 보기 — 하단 댓글과 같은 마크다운 렌더(서식·멘션 칩, raw HTML 없음) */
function CommentBody({ body }: { body: string }) {
  return (
    <div className="inline-comment-body comment-markdown">
      <MarkdownView markdown={body} />
    </div>
  );
}
