import { Banner, Button } from "@chanho/react";
import { ChevronDown } from "lucide-react";

/**
 * 커서 쪽 목록의 꼬리(WIKI-4) — "더 보기"와 그 실패, 옛 호출의 잘림 안내.
 *
 * 다음 커서가 없으면(옛 서버 포함) 아무것도 그리지 않는다. 잘림(`X-Truncated`)은 쪽 파라미터를 못 쓰는
 * 경로에서만 온다 — "전부가 아니다"를 숨기면 사용자는 목록 끝을 실제 끝으로 믿는다.
 */
export function ListMoreFooter({
  hasMore,
  loadingMore,
  moreError,
  truncated = false,
  onMore,
  label = "더 보기",
  truncatedMessage = "목록이 길어 일부만 표시했습니다.",
}: {
  hasMore: boolean;
  loadingMore: boolean;
  moreError: string | null;
  truncated?: boolean;
  onMore: () => void;
  label?: string;
  truncatedMessage?: string;
}) {
  if (!hasMore && !truncated && !moreError) return null;
  return (
    <div className="list-more-footer">
      {truncated && !hasMore ? <Banner variant="warning">{truncatedMessage}</Banner> : null}
      {moreError ? (
        <Banner variant="danger" action={{ label: "다시 시도", onClick: onMore }}>
          {moreError}
        </Banner>
      ) : null}
      {hasMore ? (
        <Button
          variant="subtle"
          loading={loadingMore}
          iconBefore={<ChevronDown size={16} aria-hidden="true" />}
          onClick={onMore}
        >
          {label}
        </Button>
      ) : null}
    </div>
  );
}
