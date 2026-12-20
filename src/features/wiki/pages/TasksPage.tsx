import { useState } from "react";
import { Link } from "react-router";
import { EmptyState, PageHeader, Skeleton } from "@chanho/react";
import { ListChecks } from "lucide-react";
import type { MyTask } from "../store/types";
import { listMyTasksSlice, setTaskDone } from "../store/wikiStore";
import { useToast } from "@chanho/react";
import { SkeletonLine, SkeletonRegion } from "../components/WikiSkeleton";
import { usePagedList } from "../lib/usePagedList";
import { ListMoreFooter } from "../components/ListMoreFooter";
import { LoadErrorState } from "../components/LoadErrorState";

/** 한 번에 읽는 작업 수(서버 기본 50·최대 200). */
const TASKS_PAGE = 50;

/**
 * 내 작업(`/tasks`, W23) — 담당자가 나인 체크박스 항목을 문서를 가로질러 모은다.
 *
 * 체크박스 목록은 있었지만 "누가 언제까지"가 없어서 회의록의 할 일이 회의록 안에서만 살았다.
 * 여기서 체크하면 **그 문서의 본문이 바뀐다**(리비전이 남는다) — 목록과 문서가 따로 놀지 않는다.
 */
export function TasksPage() {
  const toast = useToast();
  // 쪽 목록(WIKI-4) — 남은·완료 작업을 따로 쪽으로 읽는다. 옛 서버는 커서 없이 전부다.
  const openList = usePagedList((cursor) => listMyTasksSlice(false, { cursor, limit: TASKS_PAGE }), []);
  const doneList = usePagedList((cursor) => listMyTasksSlice(true, { cursor, limit: TASKS_PAGE }), []);
  const open = openList.items;
  const done = doneList.items;
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = async () => {
    await Promise.all([openList.reload(), doneList.reload()]);
  };

  const toggle = async (task: MyTask, next: boolean) => {
    const key = `${task.pageId}:${task.lineNo}`;
    setBusy(key);
    try {
      await setTaskDone(task.pageId, task.lineNo, next, task.text);
      await reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
      // 문서가 그사이 바뀌었으면(409) 목록을 새로 읽어 지금 상태를 보여 준다
      await reload();
    } finally {
      setBusy(null);
    }
  };

  const today = new Date().toISOString().slice(0, 10);

  const renderList = (items: MyTask[], label: string) => (
    <ul className="task-list" aria-label={label}>
      {items.map((task) => {
        const key = `${task.pageId}:${task.lineNo}`;
        const overdue = !task.done && task.dueDate !== null && task.dueDate < today;
        return (
          <li key={key} className={task.done ? "task-item is-done" : "task-item"}>
            <input
              type="checkbox"
              checked={task.done}
              disabled={busy === key}
              aria-label={task.text}
              onChange={(e) => void toggle(task, e.target.checked)}
            />
            <span className="task-text">{task.text}</span>
            {task.dueDate ? (
              <span className={overdue ? "task-due is-overdue" : "task-due"}>{task.dueDate}</span>
            ) : null}
            <Link className="task-source" to={`/spaces/${task.spaceId}/pages/${task.pageId}`}>
              {task.spaceName ? `${task.spaceName} / ` : ""}
              {task.pageTitle}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section className="tasks-page" aria-labelledby="tasks-page-title">
      <div id="tasks-page-title">
        <PageHeader title="내 작업" />
      </div>
      <p className="tasks-page-desc">
        문서의 체크박스 항목 중 나를 멘션한 것입니다. 여기서 체크하면 그 문서가 함께 바뀝니다.
      </p>

      {openList.error !== null ? (
        <LoadErrorState title="작업을 불러오지 못했습니다" message={openList.error} onRetry={() => void openList.reload()} />
      ) : open === null ? (
        <SkeletonRegion label="작업 불러오는 중" as="ul" className="task-list">
          {["48%", "62%", "40%", "55%"].map((width, i) => (
            <li key={i} className="task-item">
              <Skeleton width={16} height={16} />
              <SkeletonLine className="task-text wiki-skeleton-grow" width={width} />
              <SkeletonLine className="task-source" width={120} />
            </li>
          ))}
        </SkeletonRegion>
      ) : open.length === 0 && !openList.hasMore ? (
        <EmptyState
          media={<ListChecks size={32} aria-hidden="true" />}
          title="남은 작업이 없습니다"
          description="체크박스 항목에 @이름을 넣으면 그 사람의 작업이 됩니다. 날짜를 붙이면 기한이 됩니다."
        />
      ) : (
        <>
          {renderList(open, "남은 작업")}
          <ListMoreFooter
            hasMore={openList.hasMore}
            loadingMore={openList.loadingMore}
            moreError={openList.moreError}
            truncated={openList.truncated}
            onMore={() => void openList.loadMore()}
          />
        </>
      )}

      {/* 완료 목록은 따로 읽는다 — 실패하면 조용히 사라지지 않고 그 자리에서 다시 시도한다 */}
      {doneList.error !== null ? (
        <div className="tasks-done">
          <LoadErrorState
            title="완료한 작업을 불러오지 못했습니다"
            message={doneList.error}
            onRetry={() => void doneList.reload()}
          />
        </div>
      ) : done && (done.length > 0 || doneList.hasMore) ? (
        <div className="tasks-done">
          <button type="button" className="tasks-done-toggle" onClick={() => setShowDone((v) => !v)}>
            완료한 작업 {done.length}
            {doneList.hasMore ? "+" : ""}개 {showDone ? "숨기기" : "보기"}
          </button>
          {showDone ? (
            <>
              {renderList(done, "완료한 작업")}
              <ListMoreFooter
                hasMore={doneList.hasMore}
                loadingMore={doneList.loadingMore}
                moreError={doneList.moreError}
                truncated={doneList.truncated}
                onMore={() => void doneList.loadMore()}
              />
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
