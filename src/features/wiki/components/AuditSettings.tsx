import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState } from "@chanho/react";
import type { AuditEntry, User } from "../store/types";
import { listAuditFeed, listGrantAudit, listUsers } from "../store/wikiStore";
import { ListMoreFooter } from "./ListMoreFooter";
import { displayUserName } from "../lib/userName";
import { TableSkeleton } from "./WikiSkeleton";

/**
 * 스페이스 감사 로그(W23) — 스페이스 설정의 한 섹션.
 *
 * "누가 이 문서를 지웠나", "언제부터 이 페이지가 잠겼나"를 확인할 방법이 없었다. 이력이 남는
 * 것은 본문 리비전뿐이고, 지우기·제한 변경처럼 되돌리기 어려운 조작은 흔적이 없었다.
 *
 * 대상 이름은 서버가 **그때의 스냅샷**으로 준다 — 지워진 문서를 id로 다시 조회할 수는 없다.
 *
 * 기록은 두 곳에서 온다: 위키 조작(wiki-backend)과 권한 부여·회수(org-service). 스페이스 권한은
 * org-service가 소유하고 프론트가 직접 부르므로 wiki는 그 조작을 보지 못한다 — 감사에서 가장
 * 궁금한 것이 "누가 이 사람에게 권한을 줬나"라, 두 목록을 시각순으로 합쳐 하나로 보여준다.
 *
 * 위키 기록은 쪽 단위(`audit/feed`, WIKI-4)로 읽는다. 권한 이력은 한 번에 오므로, 위키 쪽이 남아 있는 동안은
 * **읽은 위키 기록의 가장 오래된 시각보다 새로운** 권한 이력만 끼워 넣는다 — 그래야 "더 보기"로 위키 기록이
 * 늘어날 때 시각 순서가 뒤엉키지 않는다. 옛 서버(피드 없음)는 최신 100건 경로로 폴백하고 잘렸으면 알린다.
 */

/** 위키 감사 한 쪽의 크기(서버 상한 100). */
const AUDIT_PAGE_SIZE = 50;

const ACTION_LABEL: Record<string, string> = {
  PAGE_TRASHED: "문서를 휴지통으로",
  PAGE_RESTORED: "문서 복원",
  PAGE_PURGED: "문서 영구 삭제",
  PAGE_RESTRICTIONS_CHANGED: "문서 제한 변경",
  PAGE_OWNER_CHANGED: "문서 소유자 변경",
  PAGE_VERIFIED: "문서 검증",
  PAGE_UNVERIFIED: "문서 검증 해제",
  ATTACHMENT_DELETED: "첨부 삭제",
  GRANT_GRANTED: "권한 부여",
  GRANT_REVOKED: "권한 회수",
  SPACE_UPDATED: "스페이스 정보 변경",
  TEMPLATE_CREATED: "템플릿 추가",
  TEMPLATE_UPDATED: "템플릿 수정",
  TEMPLATE_DELETED: "템플릿 삭제",
};

/** 모르는 action은 그대로 보여준다 — 서버가 새 종류를 내보내도 화면이 빈칸이 되지 않는다. */
function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action;
}

function formatTime(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? ""
    : at.toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
}

interface AuditLoaded {
  wiki: AuditEntry[];
  grants: AuditEntry[];
  /** 다음에 읽을 위키 쪽 번호 — null이면 끝 */
  nextPage: number | null;
  truncated: boolean;
}

const newestFirst = (a: AuditEntry, b: AuditEntry) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "");

export function AuditSettings({ spaceId }: { spaceId: string }) {
  const [loaded, setLoaded] = useState<AuditLoaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  /**
   * 요청 세대 — 스페이스가 바뀌거나 다시 읽을 때마다 오른다. 응답은 자기 세대일 때만 반영한다(클로저의 spaceId끼리
   * 비교하면 같은 렌더의 값이라 바뀐 것을 못 잡는다 — 남의 스페이스 기록이 이어 붙는다).
   */
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const gen = ++generation.current;
    try {
      /*
       * 두 원장을 함께 읽어 시각순으로 합친다.
       *
       * 권한 이력을 못 읽는다고 위키 기록까지 감추지는 않는다 — 권한 조회 범위가 더 좁을 수
       * 있고(전역 관리자 정책), 그때 화면이 통째로 비면 있는 기록도 못 보게 된다.
       */
      const [wiki, grants] = await Promise.all([
        listAuditFeed(spaceId, { page: 0, size: AUDIT_PAGE_SIZE }),
        listGrantAudit(spaceId).catch(() => [] as AuditEntry[]),
      ]);
      if (gen !== generation.current) return;
      const more = !wiki.legacy && (wiki.page + 1) * wiki.size < wiki.total;
      setLoaded({ wiki: wiki.entries, grants, nextPage: more ? wiki.page + 1 : null, truncated: wiki.truncated });
      setError(null);
    } catch (reason) {
      if (gen !== generation.current) return;
      setLoaded({ wiki: [], grants: [], nextPage: null, truncated: false });
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [spaceId]);

  useEffect(() => {
    setLoaded(null);
    setLoadingMore(false);
    setMoreError(null);
    void reload();
    void listUsers().then(setUsers).catch(() => setUsers([]));
  }, [reload]);

  const loadMore = async () => {
    if (!loaded || loaded.nextPage === null || loadingMore) return;
    const gen = generation.current;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const wiki = await listAuditFeed(spaceId, { page: loaded.nextPage, size: AUDIT_PAGE_SIZE });
      if (gen !== generation.current) return;
      const more = (wiki.page + 1) * wiki.size < wiki.total && wiki.entries.length > 0;
      setLoaded((prev) => prev && {
        ...prev,
        // 쪽 사이에 새 기록이 끼면 같은 행이 두 번 올 수 있다 — id로 한 번만
        wiki: [...prev.wiki, ...wiki.entries.filter((e) => !prev.wiki.some((p) => p.id === e.id))],
        nextPage: more ? wiki.page + 1 : null,
      });
    } catch (reason) {
      if (gen === generation.current) setMoreError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (gen === generation.current) setLoadingMore(false);
    }
  };

  const entries = loaded === null ? null : mergeAudit(loaded);

  if (error) {
    // 권한 탭과 같은 방식 — 빈 목록으로 덮으면 "권한이 없는 건지 기록이 없는 건지" 구분되지 않는다.
    return <EmptyState title="감사 로그를 볼 수 없습니다" description={error} />;
  }

  if (entries === null) {
    return <TableSkeleton label="감사 로그 로딩 중" className="audit-table" headers={["시각", "한 일", "대상", "사용자"]} />;
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        title="기록이 없습니다"
        description="문서 삭제·복원, 제한 변경처럼 되돌리기 어려운 조작이 여기에 남습니다."
      />
    );
  }

  const actorName = (id: string) =>
    users.find((u) => u.id === id)?.name ?? displayUserName(id);

  return (
    <>
      <table className="audit-table" aria-label="감사 로그">
        <thead>
          <tr>
            <th scope="col">시각</th>
            <th scope="col">한 일</th>
            <th scope="col">대상</th>
            <th scope="col">사용자</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className="audit-time">{formatTime(entry.createdAt)}</td>
              <td>{actionLabel(entry.action)}</td>
              <td>
                <span className="audit-target">{entry.targetLabel}</span>
                {entry.detail ? <span className="audit-detail">{entry.detail}</span> : null}
              </td>
              <td>{actorName(entry.actorId)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ListMoreFooter
        hasMore={(loaded?.nextPage ?? null) !== null}
        loadingMore={loadingMore}
        moreError={moreError}
        truncated={loaded?.truncated ?? false}
        truncatedMessage="최신 100건만 표시했습니다."
        onMore={() => void loadMore()}
      />
    </>
  );
}

/** 위키 쪽이 남아 있으면 읽은 범위(가장 오래된 위키 기록) 안의 권한 이력만 끼운다 — 시각 순서 보존. */
function mergeAudit({ wiki, grants, nextPage }: AuditLoaded): AuditEntry[] {
  const oldestWiki = wiki.length > 0 ? wiki[wiki.length - 1].createdAt ?? "" : null;
  const inRange =
    nextPage === null || oldestWiki === null ? grants : grants.filter((g) => (g.createdAt ?? "") >= oldestWiki);
  return [...wiki, ...inRange].sort(newestFirst);
}
