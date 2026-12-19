import { Button } from "@chanho/react";

export interface LoadErrorStateProps {
  /** 무엇을 못 읽었는가 — "라벨을 불러오지 못했습니다" */
  title: string;
  /** 서버가 준 사유(403 "권한이 없습니다." · 503 서비스 문구 등) — 그대로 보인다 */
  message: string;
  onRetry?: () => void;
  className?: string;
}

/**
 * 로드 실패 자리(WIKI-4) — 빈 목록이나 끝없는 스켈레톤 대신 "못 읽었다 + 왜 + 다시 시도"를 보인다.
 * 보기·홈 화면이 먼저 쓰던 `.page-view-error` 상자와 같은 모양이다(같은 실패는 같은 모양으로).
 */
export function LoadErrorState({ title, message, onRetry, className }: LoadErrorStateProps) {
  return (
    <div className={className ? `page-view-error ${className}` : "page-view-error"} role="alert">
      <p>
        {title}: {message}
      </p>
      {onRetry ? (
        <div className="page-view-error-actions">
          <Button variant="subtle" onClick={onRetry}>
            다시 시도
          </Button>
        </div>
      ) : null}
    </div>
  );
}
