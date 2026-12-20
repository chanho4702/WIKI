import { Link, useOutletContext, useParams } from "react-router";
import { EmptyState, Skeleton } from "@chanho/react";
import { FileText, Folder, Tag } from "lucide-react";
import { listPagesWithLabelSlice, listSpaceLabels } from "../store/wikiStore";
import type { WikiOutletContext } from "../components/wikiContext";
import { contentPathIn } from "../lib/contentPath";
import { ListSkeleton, SkeletonRegion } from "../components/WikiSkeleton";
import { LoadErrorState } from "../components/LoadErrorState";
import { useLoad } from "../lib/useLoad";
import { usePagedList } from "../lib/usePagedList";
import { ListMoreFooter } from "../components/ListMoreFooter";

/** 한 번에 읽는 라벨 문서 수(서버 기본 100·최대 500). */
const LABEL_PAGES_PAGE = 100;

/**
 * 라벨 탐색 (`/spaces/:spaceId/labels`, `/spaces/:spaceId/labels/:name`).
 * 컨플루언스의 "라벨로 찾아보기"에 해당한다 — 트리로는 못 찾는 가로 분류를 여는 화면.
 */
export function LabelsPage() {
  const { spaceId, name } = useParams();
  const { space } = useOutletContext<WikiOutletContext>();
  // 라벨을 바꿔 누르는 사이 늦게 온 이전 라벨의 결과가 새 목록을 덮지 않게 — useLoad가 버린다
  const labelsLoad = useLoad(() => (spaceId ? listSpaceLabels(spaceId) : null), [spaceId]);
  // 쪽 목록(WIKI-4) — 라벨이 수천 문서에 붙어도 첫 화면은 한 쪽이다. 옛 서버는 커서 없이 전부다.
  const pagesLoad = usePagedList(
    (cursor) => (spaceId && name ? listPagesWithLabelSlice(spaceId, name, { cursor, limit: LABEL_PAGES_PAGE }) : null),
    [spaceId, name],
  );
  const labels = labelsLoad.data;
  const pages = pagesLoad.items;

  return (
    <div className="labels-page">
      <header>
        <h1 className="labels-page-title">라벨</h1>
        <p className="labels-page-desc">{space.name}에서 사용 중인 라벨입니다.</p>
      </header>

      {labelsLoad.error !== null ? (
        <LoadErrorState title="라벨을 불러오지 못했습니다" message={labelsLoad.error} onRetry={labelsLoad.retry} />
      ) : labels === undefined ? (
        <SkeletonRegion label="라벨 로딩 중" as="ul" className="labels-cloud">
          {[72, 96, 64, 88, 56, 80].map((width, i) => (
            <li key={i}>
              <Skeleton width={width} height={20} radius="full" />
            </li>
          ))}
        </SkeletonRegion>
      ) : labels.length === 0 ? (
        <EmptyState
          title="아직 라벨이 없습니다"
          description="페이지 아래 '라벨 추가'로 문서를 분류할 수 있습니다."
        />
      ) : (
        <ul className="labels-cloud">
          {labels.map((label) => (
            <li key={label.name}>
              <Link
                to={`/spaces/${spaceId}/labels/${encodeURIComponent(label.name)}`}
                className={label.name === name ? "label-chip label-chip-active" : "label-chip"}
                aria-current={label.name === name ? "page" : undefined}
              >
                <Tag size={12} aria-hidden="true" />
                {label.name}
                <span className="label-chip-count">{label.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {name ? (
        <section aria-label={`${name} 라벨이 붙은 문서`}>
          <h2 className="labels-page-subtitle">{name}</h2>
          {pagesLoad.error !== null ? (
            <LoadErrorState title="문서를 불러오지 못했습니다" message={pagesLoad.error} onRetry={() => void pagesLoad.reload()} />
          ) : pages === null ? (
            <ListSkeleton label="문서 로딩 중" rows={4} media="icon" lines={1} className="labels-results" />
          ) : pages.length === 0 && !pagesLoad.hasMore ? (
            <EmptyState title="이 라벨이 붙은 문서가 없습니다" />
          ) : (
            <ul className="labels-results">
              {pages.map((page) => (
                <li key={page.id}>
                  <Link to={contentPathIn(spaceId ?? "", page)}>
                    {page.icon ? (
                      <span aria-hidden="true">{page.icon}</span>
                    ) : page.type === "folder" ? (
                      <Folder size={14} aria-hidden="true" />
                    ) : (
                      <FileText size={14} aria-hidden="true" />
                    )}
                    {page.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <ListMoreFooter
            hasMore={pagesLoad.hasMore}
            loadingMore={pagesLoad.loadingMore}
            moreError={pagesLoad.moreError}
            truncated={pagesLoad.truncated}
            onMore={() => void pagesLoad.loadMore()}
          />
        </section>
      ) : null}
    </div>
  );
}
