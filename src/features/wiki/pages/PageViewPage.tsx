import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useOutletContext, useParams, useLocation } from "react-router";
import { Avatar, Banner, Button, Dropdown, Lozenge, Tooltip, useToast } from "@chanho/react";
import { parseTasks } from "../lib/tasks";
import { DraftBadge } from "../components/DraftBadge";
import { CopyPageDialog, MovePageDialog } from "../components/PageMoveCopyDialogs";
import type { MouseEvent as ReactMouseEvent } from "react";
import { applyOverflowTitle } from "../components/TruncatedText";
import { Archive, BadgeCheck, ChevronRight, Copy, Download, FileText, FileUp, FolderInput, History, LayoutTemplate, Maximize2, Minimize2, MoreHorizontal, Pencil, Share2, Trash2, Star, Lock, UserCog } from "lucide-react";
import type { DeletePageOptions, Page, PageNode, PageRestrictions, User } from "../store/types";
import {
  deletePage,
  getPage,
  getPageRestrictions,
  listAncestors,
  listChildren,
  listUsers,
  recordPageView,
  savePageAsTemplate,
  archivePage,
  unarchivePage,
  setTaskDone,
  unverifyPage,
  downloadPageDocx,
} from "../store/wikiStore";
import { USE_BACKEND } from "../store/apiClient";
import { MarkdownImportDialog } from "../components/MarkdownImportDialog";
import type { WikiOutletContext } from "../components/wikiContext";
import { MarkdownView } from "../components/MarkdownView";
import { scrollToWikiHeading, TableOfContents } from "../components/TableOfContents";
import { ChildPages } from "../components/ChildPages";
import { DeleteContentDialog } from "../components/DeleteContentDialog";
import { CommentSection } from "../components/CommentSection";
import { PageLabels } from "../components/PageLabels";
import { Backlinks } from "../components/Backlinks";
import { PageAttachments } from "../components/PageAttachments";
import { ExportDialog } from "../components/ExportDialog";
import { ShareDialog } from "../components/ShareDialog";
import { WatchButton } from "../components/WatchButton";
import { InlineCommentLayer } from "../components/InlineCommentLayer";
import { PageReactions } from "../components/PageReactions";
import { usePageWidth } from "../lib/pageWidth";
import { removeStarredPage, useStarredPages } from "../lib/starredPages";
import { RestrictionsDialog } from "../components/RestrictionsDialog";
import { usePersonName } from "../lib/userName";
import { recordVisit } from "../lib/recentVisits";
import { PageOwnerDialog } from "../components/PageOwnerDialog";
import { PageVerifyDialog } from "../components/PageVerifyDialog";
import { editedSinceVerification, verificationState } from "../lib/verification";
import { useReadOnly } from "../lib/readOnly";
import { PersonLink } from "../components/PersonLink";
import { PageSkeleton } from "../components/WikiSkeleton";

/** "2026-12-03" → "2026-12-03"(그대로). 무효 값은 빈 문자열 — 배지에 "Invalid Date"가 뜨지 않게. */
function formatVerifiedUntil(date: string | null | undefined): string {
  if (!date) return "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

/** 수정일 표기: 2026-07-10T10:00:00.000Z → "2026년 7월 10일". 빈 값/무효 날짜는 ""(백엔드 모드에서
 * 시각이 없을 때 "Invalid Date" 노출 방지 — 설계 §9). */
function formatDate(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
}


/**
 * 페이지 로딩 자리표시 — 제목·메타·본문 문단의 자리를 미리 잡아 콘텐츠가 들어올 때 화면이
 * 밀리지 않게 한다. 마지막 줄을 짧게 두어 문단의 끝처럼 보이게 한다.
 * 시각 장식이라 aria-hidden이고, 진행 상황은 role=status 문구가 담당한다.
 */
function PageViewSkeleton() {
  return (
    <div className="page-view">
      <PageSkeleton label="페이지 로딩 중" breadcrumb meta />
    </div>
  );
}

export function PageViewPage() {
  const readOnly = useReadOnly();
  const personName = usePersonName();
  const { spaceId, pageId } = useParams();
  const { space, reloadPages } = useOutletContext<WikiOutletContext>();
  /**
   * 경로(브레드크럼)와 삭제 다이얼로그의 하위 개수는 서버에서 읽는다(2026-08-29).
   * 예전에는 화면이 들고 있던 스페이스 전 페이지를 거슬러 올라가 계산했다 —
   * 그 배열이 사라지면(지연 트리) 조용히 빈 경로가 된다.
   */
  const [ancestors, setAncestors] = useState<PageNode[]>([]);
  const [childCount, setChildCount] = useState(0);
  const navigate = useNavigate();
  const toast = useToast();
  // undefined = 로딩 중, null = 없음
  const [page, setPage] = useState<Page | null | undefined>(undefined);
  const [users, setUsers] = useState<User[]>([]);
  // Task 18: 페이지 너비 토글 — early return 이전에 호출해야 하는 훅
  const { width, toggle: toggleWidth } = usePageWidth(pageId);
  // 페이지 별표 — 사이드바 "별표 표시"와 같은 저장소를 구독한다(토글 즉시 반영)
  const { starred: starredPages, toggle: toggleStar } = useStarredPages();
  // 삭제 확인 다이얼로그(공통 ConfirmDialog) — "…" 드롭다운의 삭제에서 연다
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [ownerOpen, setOwnerOpen] = useState(false);
  // 이동·복제(F-02) — 트리 행 메뉴와 같은 대화상자를 연다
  const [moveOpen, setMoveOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  /** Word 내보내기 — 이 문서 하나. 하위 포함은 내보내기 대화상자에서 고른다. */
  const handleWordExport = async () => {
    if (!page) return;
    try {
      await downloadPageDocx(page.id, false, page.title);
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    }
  };

  /** 검증 해제(W27-5) — 되돌리기 쉬운 조작이라 확인 없이 바로 지운다. */
  const handleUnverify = async () => {
    if (!page) return;
    try {
      setPage(await unverifyPage(page.id));
      toast({ title: "검증을 해제했습니다", appearance: "success" });
    } catch (error) {
      toast({
        title: "검증을 해제하지 못했습니다",
        description: error instanceof Error ? error.message : String(error),
        appearance: "danger",
      });
    }
  };

  /**
   * 본문만 템플릿으로 가져간다(서버가 그렇게 만든다) — 제목까지 가져오면 그 템플릿으로 만든
   * 문서마다 같은 제목이 붙는다. 관리 권한이 없으면 서버가 거절하고 그 메시지를 그대로 보여준다.
   */
  /** 본문 체크박스 토글(W23) — 편집이라 리비전이 남는다. 결과 Page로 즉시 갱신한다. */
  const handleTaskToggle = async (lineNo: number, done: boolean) => {
    if (!page) return;
    // 화면이 본 그 줄의 항목 텍스트를 함께 보낸다 — 그사이 줄이 밀렸으면 서버가 409로 거부한다
    const expectedText = parseTasks(page.body).find((t) => t.lineNo === lineNo)?.text;
    try {
      await setTaskDone(page.id, lineNo, done, expectedText);
      const refreshed = await getPage(page.id);
      if (refreshed) setPage(refreshed);
    } catch (error) {
      toast({
        title: "작업 상태를 바꾸지 못했습니다",
        description: error instanceof Error ? error.message : String(error),
        appearance: "danger",
      });
      // 문서가 바뀌었다면 최신본으로 다시 그려 사용자가 바로 다시 고를 수 있게 한다
      const refreshed = await getPage(page.id).catch(() => null);
      if (refreshed) setPage(refreshed);
    }
  };

  /** 보관/해제 — 하위도 함께 간다(서버 규칙). 결과 Page로 즉시 갱신하고 트리를 다시 읽는다. */
  const handleArchiveToggle = async () => {
    if (!page) return;
    try {
      const next = page.archivedAt ? await unarchivePage(page.id) : await archivePage(page.id);
      setPage(next);
      await reloadPages();
      toast({
        title: next.archivedAt ? `"${next.title}"을(를) 보관했습니다` : `"${next.title}"의 보관을 해제했습니다`,
        appearance: "success",
      });
    } catch (error) {
      toast({
        title: page.archivedAt ? "보관 해제 실패" : "보관 실패",
        description: error instanceof Error ? error.message : String(error),
        appearance: "danger",
      });
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!page) return;
    try {
      const template = await savePageAsTemplate(page.id);
      toast({ title: `템플릿 "${template.name}"을(를) 저장했습니다`, appearance: "success" });
    } catch (error) {
      toast({
        title: "템플릿 저장 실패",
        description: error instanceof Error ? error.message : String(error),
        appearance: "danger",
      });
    }
  };
  const bodyRef = useRef<HTMLDivElement>(null);
  // 본문의 비동기 장식(스마트 링크 카드)이 바뀐 횟수 — 인라인 댓글이 이 값이 바뀌면 다시 칠한다
  const [decorations, setDecorations] = useState(0);
  const bumpDecorations = useCallback(() => setDecorations((n) => n + 1), []);
  /**
   * `#slug`로 들어오면 그 헤딩까지 내린다(W23). 본문은 비동기로 오므로 브라우저의 기본 앵커
   * 점프는 대상이 아직 없을 때 일어나 빈손으로 끝난다 — 본문이 그려진 뒤 다시 한 번 찾는다.
   */
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash || !page) return;
    const id = decodeURIComponent(hash.slice(1));
    scrollToWikiHeading(id);
  }, [hash, page]);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    // 익명 인스턴스는 org 사용자 디렉터리를 부르지 않는다 — 이름을 쓰는 자리가 전부 빠진다.
    if (readOnly) return;
    void listUsers().then(setUsers).catch(() => setUsers([]));
  }, []);

  // 경로·하위 개수 — 부가 정보라 실패해도 본문을 막지 않는다(빈 값으로 둔다).
  useEffect(() => {
    if (!pageId || !spaceId) return;
    let cancelled = false;
    void listAncestors(pageId)
      .then((chain) => {
        if (!cancelled) setAncestors(chain);
      })
      .catch(() => {
        if (!cancelled) setAncestors([]);
      });
    void listChildren(spaceId, pageId)
      .then((children) => {
        if (!cancelled) setChildCount(children.length);
      })
      .catch(() => {
        if (!cancelled) setChildCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [pageId, spaceId]);

  // 조회수 — 진입 시 1회 기록하고 누적치를 표시한다. 부가 신호라 실패는 조용히 무시(표시 생략).
  const [views, setViews] = useState<number | null>(null);
  // 로드 실패(403 페이지 제한·503 등) — 빈 화면/무한 스켈레톤으로 삼키지 않고 에러 상태로 노출
  const [loadError, setLoadError] = useState<string | null>(null);
  // 페이지 제한(W18) — 자물쇠 아이콘 상태 + 다이얼로그. 실패는 조용히(버튼만 기본 상태)
  const [restrictions, setRestrictions] = useState<PageRestrictions | null>(null);
  const [restrictionsOpen, setRestrictionsOpen] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!pageId) return;
    setPage(undefined);
    setViews(null);
    setLoadError(null);
    setRestrictions(null);
    setRestrictionsOpen(false);

    // 본문 VIEW와 제한 관리 권한은 다르다. 두 요청을 독립적으로 시작해야 본문에서 막힌
    // space ADMIN도 제한 API 성공 결과로 복구 버튼을 볼 수 있고, 정상 화면도 waterfall이 없다.
    // 읽기 전용에는 제한 관리 UI가 없다 — docs 백엔드가 403으로 막는 요청을 보내지 않는다.
    if (!readOnly) {
      void getPageRestrictions(pageId)
        .then(setRestrictions)
        .catch(() => setRestrictions(null));
    }
    void getPage(pageId)
      .then((p) => {
        setPage(p);
        if (p) {
          recordVisit(p.id); // "이어서 작업"용 방문 로그(클라이언트)
          // 공개 문서 인스턴스는 조회수를 세지 않는다(설계 §2.1 — 서버도 이 POST를 403으로 막는다).
          if (!readOnly) {
            void recordPageView(p.id)
              .then(setViews)
              .catch(() => {});
          }
        }
      })
      .catch((e: unknown) => {
        // 서버의 한국어 메시지(예: "이 페이지를 볼 권한이 없습니다" — W18 제한)를 그대로 보여준다
        setLoadError(e instanceof Error ? e.message : "페이지를 불러오지 못했습니다");
      });
  }, [pageId, loadAttempt, readOnly]);

  if (loadError) {
    return (
      <div className="page-view-error" role="alert">
        <p>{loadError}</p>
        <div className="page-view-error-actions">
          <Button variant="subtle" onClick={() => navigate(-1)}>
            뒤로 가기
          </Button>
          {pageId && restrictions ? (
            <Button onClick={() => setRestrictionsOpen(true)}>페이지 제한 관리</Button>
          ) : null}
        </div>
        {pageId ? (
          <RestrictionsDialog
            open={restrictionsOpen}
            onOpenChange={setRestrictionsOpen}
            pageId={pageId}
            users={users}
            onSaved={(saved) => {
              setRestrictions(saved);
              setLoadAttempt((attempt) => attempt + 1);
            }}
          />
        ) : null}
      </div>
    );
  }
  if (page === undefined) {
    return <PageViewSkeleton />;
  }
  if (page === null) {
    return <p>페이지를 찾을 수 없습니다</p>;
  }
  if (page.spaceId !== spaceId) {
    // 잘못된 스페이스 URL — 페이지가 속한 스페이스로 redirect (W1 최종리뷰 인계 ①)
    return <Navigate to={`/spaces/${page.spaceId}/pages/${page.id}`} replace />;
  }

  /**
   * 브레드크럼 크럼에 넘칠 때만 title을 붙인다 — DS PageHeader는 label을 문자열로만 받아
   * 우리가 요소로 감쌀 수 없다. 그래서 헤더에 한 번 위임해 두고 렌더된 크럼을 직접 손댄다.
   */
  const handleCrumbHover = (event: ReactMouseEvent<HTMLElement>) => {
    const crumb = (event.target as HTMLElement).closest<HTMLElement>(
      'ol > li > a, ol > li > [aria-current="page"]',
    );
    if (crumb && event.currentTarget.contains(crumb)) {
      applyOverflowTitle(crumb, crumb.textContent ?? "");
    }
  };

  // 경로: 스페이스 → 조상들 → 현재 페이지(href 없음 = 현재 위치)
  const breadcrumbs: { label: string; href?: string }[] = [
    { label: space.name, href: `/spaces/${space.id}` },
    ...ancestors.map((a) => ({ label: a.title, href: `/spaces/${space.id}/pages/${a.id}` })),
    { label: page.title },
  ];

  const handleDelete = async (options?: DeletePageOptions) => {
    setDeleting(true);
    try {
      await deletePage(page.id, options);
      removeStarredPage(page.id); // 죽은 별표가 목록에 남지 않게
      toast({ title: `"${page.title}" 페이지를 삭제했습니다`, appearance: "success" });
      // 이동 전에 다이얼로그를 닫는다 — 열린 채로 언마운트되면 Radix가 배경에 걸어둔
      // aria-hidden이 해제되지 않아 삭제 후 사이드바·본문이 접근성 트리에서 통째로 사라진다.
      setConfirmOpen(false);
      await reloadPages();
      navigate(
        page.parentId ? `/spaces/${space.id}/pages/${page.parentId}` : `/spaces/${space.id}`,
      );
    } catch (error) {
      toast({
        title: "삭제 실패",
        description: error instanceof Error ? error.message : String(error),
        appearance: "danger",
      });
      // 실패 시 다이얼로그를 닫아 페이지로 돌아간다(사유는 Toast로 안내). 성공 시엔 이동으로 언마운트됨.
      setConfirmOpen(false);
      setDeleting(false);
    }
  };

  return (
    <>
      {/* 문서 상단 바(48px, 명세 §6.2) — 왼쪽 경로, 오른쪽 문서 액션. 제목 옆에 몰려 줄바꿈을 일으키던 액션을
        * 본문 위 막대로 옮겼다. 본문 칼럼이 아니라 본문 영역 전체 폭을 쓰므로 article 바깥(.wiki-content의 자식)에 둔다. */}
      <div className="page-view-bar">
        <nav className="page-view-crumbs" aria-label="현재 위치" onMouseOver={handleCrumbHover}>
          <ol>
            {breadcrumbs.map((crumb, i) => (
              <li key={i}>
                {crumb.href ? (
                  <Link to={crumb.href}>{crumb.label}</Link>
                ) : (
                  <span aria-current="page">{crumb.label}</span>
                )}
                {i < breadcrumbs.length - 1 ? <ChevronRight size={12} aria-hidden="true" /> : null}
              </li>
            ))}
          </ol>
        </nav>
        <div className="page-view-actions">
            {/* 자물쇠(W18) — 제한이 있으면 채워진 자물쇠. 다이얼로그에서 보기/편집 제한 관리 */}
            {readOnly ? null : (
            <Tooltip content="페이지 제한">
              <Button
                size="small"
                variant="ghost"
                iconOnly
                aria-label="페이지 제한"
                aria-pressed={
                  (restrictions?.view.length ?? 0) > 0 || (restrictions?.edit.length ?? 0) > 0
                }
                onClick={() => setRestrictionsOpen(true)}
              >
                <Lock
                  size={16}
                  aria-hidden="true"
                  className={
                    (restrictions?.view.length ?? 0) > 0 || (restrictions?.edit.length ?? 0) > 0
                      ? "page-lock page-lock--on"
                      : "page-lock"
                  }
                />
              </Button>
            </Tooltip>
            )}
            {/* 별표 — 사이드바 "별표 표시" 목록에 모인다. 눌림 상태는 채운 별 + aria-pressed */}
            {readOnly ? null : (
            <Tooltip content={starredPages.includes(page.id) ? "별표 해제" : "별표"}>
              <Button
                size="small"
                variant="ghost"
                iconOnly
                aria-label="별표"
                aria-pressed={starredPages.includes(page.id)}
                onClick={() => toggleStar({ id: page.id, spaceId: space.id, title: page.title, icon: page.icon })}
              >
                <Star
                  size={16}
                  aria-hidden="true"
                  className={starredPages.includes(page.id) ? "page-star page-star--on" : "page-star"}
                />
              </Button>
            </Tooltip>
            )}
            {readOnly ? null : (
              <>
                <WatchButton pageId={page.id} />
                {/* 히스토리(W30): 전용 화면으로 이동한다 — 모달로는 버전이 쌓일수록 읽히지 않았다 */}
                <Tooltip content="히스토리">
                  <Button
                    size="small"
                    variant="ghost"
                    iconOnly
                    aria-label="히스토리"
                    onClick={() => navigate(`/spaces/${space.id}/pages/${page.id}/history`)}
                  >
                    <History size={16} aria-hidden="true" />
                  </Button>
                </Tooltip>
              </>
            )}
            {/* 전체 너비: 아이콘 버튼 + Tooltip. 접근 이름은 aria-label로 고정("전체 너비") */}
            <Tooltip content={width === "full" ? "기본 너비" : "전체 너비"}>
              <Button
                size="small"
                variant="ghost"
                iconOnly
                aria-label="전체 너비"
                aria-pressed={width === "full"}
                onClick={toggleWidth}
              >
                {width === "full" ? (
                  <Minimize2 size={16} aria-hidden="true" />
                ) : (
                  <Maximize2 size={16} aria-hidden="true" />
                )}
              </Button>
            </Tooltip>
            {/* 보조·주 액션 묶음 — 아이콘 토글과 1px 선으로 가른다(명세 §6.2) */}
            <span className="page-view-actions-sep" aria-hidden="true" />
            {readOnly ? null : (
              <>
                {/* 공유(W23) — 보는 사람이면 누구나. 헤더 액션 중 가장 자주 눌리는 것이라 드롭다운에 숨기지 않는다 */}
                <Button
                  size="small"
                  variant="secondary"
                  iconBefore={<Share2 size={14} aria-hidden="true" />}
                  onClick={() => setShareOpen(true)}
                >
                  공유
                </Button>
                {page.archivedAt ? null : (
                  <Button
                    size="small"
                    iconBefore={<Pencil size={14} aria-hidden="true" />}
                    onClick={() => navigate(`/spaces/${space.id}/pages/${page.id}/edit`)}
                  >
                    편집
                  </Button>
                )}
              </>
            )}
            {/* 삭제는 "…" 드롭다운으로 이동 + confirm 다이얼로그 */}
            <Dropdown
              trigger={
                <Button
                  size="small"
                  variant="ghost"
                  iconOnly
                  aria-label="더 보기"
                  title="더 보기"
                >
                  <MoreHorizontal size={16} aria-hidden="true" />
                </Button>
              }
              items={[
                {
                  label: "내보내기",
                  icon: <Download size={16} aria-hidden="true" />,
                  onSelect: () => setExportOpen(true),
                },
                // Word는 서버 렌더러가 만든다 — 목업(서버 없음)에서는 메뉴를 두지 않는다
                ...(USE_BACKEND
                  ? [
                      {
                        label: "Word로 내보내기",
                        icon: <FileText size={16} aria-hidden="true" />,
                        onSelect: () => void handleWordExport(),
                      },
                    ]
                  : []),
                // 나머지는 전부 쓰기다 — 읽기 전용에서는 "…"에 내보내기 하나만 남는다
                ...(readOnly
                  ? []
                  : [
                      {
                        label: "페이지 히스토리",
                        icon: <History size={16} aria-hidden="true" />,
                        onSelect: () => navigate(`/spaces/${space.id}/pages/${page.id}/history`),
                      },
                      // 이동·복제(F-02, 컨플 문서 ⋯ 메뉴의 Move/Copy) — 트리에서만 되던 것을 문서를 보다가도 한다.
                      // 보관 문서는 편집처럼 숨긴다(보관 해제 전에는 구조를 바꾸지 않는다). 권한은 서버가 판정한다.
                      // canEdit은 단건 조회에서만 온다 — false일 때만 숨기고, 모르면(null) 보여 준다
                      ...(page.archivedAt || page.canEdit === false
                        ? []
                        : [
                            {
                              label: "이동…",
                              icon: <FolderInput size={16} aria-hidden="true" />,
                              onSelect: () => setMoveOpen(true),
                            },
                            {
                              label: "복제",
                              icon: <Copy size={16} aria-hidden="true" />,
                              onSelect: () => setCopyOpen(true),
                            },
                            {
                              // 이 문서 아래에 .md 파일마다 하위 문서를 만든다
                              label: "Markdown 가져오기…",
                              icon: <FileUp size={16} aria-hidden="true" />,
                              onSelect: () => setImportOpen(true),
                            },
                          ]),
                      {
                        // 보관(W23) — 끝났지만 남겨 둘 문서. 트리·검색에서 빠지고 링크로는 열린다
                        label: page.archivedAt ? "보관 해제" : "보관",
                        icon: <Archive size={16} aria-hidden="true" />,
                        onSelect: () => void handleArchiveToggle(),
                      },
                      {
                        // 소유자·검증(W27-5) — "이 문서 담당이 누구고, 아직 맞는 얘기인가"
                        label: "소유자 지정",
                        icon: <UserCog size={16} aria-hidden="true" />,
                        onSelect: () => setOwnerOpen(true),
                      },
                      {
                        label: page.verifiedUntil ? "검증 해제" : "검증하기",
                        icon: <BadgeCheck size={16} aria-hidden="true" />,
                        onSelect: () =>
                          page.verifiedUntil ? void handleUnverify() : setVerifyOpen(true),
                      },
                      {
                        // 템플릿을 처음부터 쓰는 사람은 드물다 — 이미 잘 쓴 문서 하나가 곧 형식이다
                        label: "템플릿으로 저장",
                        icon: <LayoutTemplate size={16} aria-hidden="true" />,
                        onSelect: () => void handleSaveAsTemplate(),
                      },
                      {
                        label: "삭제",
                        danger: true,
                        icon: <Trash2 size={16} aria-hidden="true" />,
                        onSelect: () => setConfirmOpen(true),
                      },
                    ]),
              ]}
            />
        </div>
      </div>
    <article className={`page-view${width === "full" ? " page-view--full" : ""}`}>
      <header className="page-view-header">
        <h1>{page.icon ? `${page.icon} ${page.title}` : page.title}</h1>
      </header>
      <ExportDialog open={exportOpen} onOpenChange={setExportOpen} page={page} />
      {readOnly ? null : (
        <>
          <ShareDialog open={shareOpen} onOpenChange={setShareOpen} page={page} users={users} />
          <PageOwnerDialog
            open={ownerOpen}
            onOpenChange={setOwnerOpen}
            page={page}
            users={users}
            onSaved={setPage}
          />
          <MovePageDialog
            page={moveOpen ? { id: page.id, title: page.title, parentId: page.parentId, childCount } : null}
            spaceId={page.spaceId}
            onClose={() => setMoveOpen(false)}
            onMoved={async (target) => {
              await reloadPages();
              if (target.spaceId !== page.spaceId) {
                // 다른 스페이스로 옮겼으면 그 스페이스의 같은 문서로 따라간다
                navigate(`/spaces/${target.spaceId}/pages/${page.id}`);
                return;
              }
              const refreshed = await getPage(page.id).catch(() => null);
              if (refreshed) setPage(refreshed);
            }}
          />
          <CopyPageDialog
            page={copyOpen ? { id: page.id, title: page.title, parentId: page.parentId, childCount } : null}
            spaceId={page.spaceId}
            onClose={() => setCopyOpen(false)}
            onCopied={() => reloadPages()}
          />
          <MarkdownImportDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            spaceId={page.spaceId}
            parent={{ id: page.id, title: page.title }}
            onImported={async (created) => {
              await reloadPages();
              if (created[0]) navigate(`/spaces/${page.spaceId}/pages/${created[0].id}`);
            }}
          />
          <PageVerifyDialog
            open={verifyOpen}
            onOpenChange={setVerifyOpen}
            page={page}
            onSaved={setPage}
          />
          <DeleteContentDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title={page.title}
            type={page.type}
            childCount={childCount}
            loading={deleting}
            onConfirm={handleDelete}
          />
          <RestrictionsDialog
            open={restrictionsOpen}
            onOpenChange={setRestrictionsOpen}
            pageId={page.id}
            users={users}
            onSaved={setRestrictions}
          />
        </>
      )}
      {(() => {
        // 작성자: 이름을 못 찾고 id만 있으면(백엔드 모드) `사용자 #{id}` 폴백. id도 없으면 표기 없음.
        const editorName = personName(page.updatedBy, users);
        // 이관 문서의 원본 작성자(W29 M3) — 서버가 우리 계정과 **대조하지 못했을 때만** 이름이 온다.
        // 그때 `updatedBy`는 이관 담당자라, 그대로 보여주면 남의 글을 그 사람이 쓴 것처럼 보인다.
        // 읽기 전용(공개 문서)에서는 다른 "누가"와 같은 규칙으로 숨긴다(lib/userName.ts).
        const importedAuthor = personName(null, users, page.importedAuthorName);
        const updatedLabel = formatDate(page.updatedAt);
        // 소유자(W27-5) — 정하지 않은 문서에는 아무것도 표시하지 않는다(createdBy로 대신하지 않는다)
        const ownerName = personName(page.ownerId, users);
        const verified = verificationState(page);
        const untilLabel = formatVerifiedUntil(page.verifiedUntil);
        // 검증은 편집으로 자동 해제되지 않는다 — 대신 "그 검증 이후 본문이 바뀌었다"를 덧붙인다
        const editedSince = verified !== "none" && editedSinceVerification(page);
        if (
          !editorName &&
          !importedAuthor &&
          !updatedLabel &&
          views === null &&
          !ownerName &&
          verified === "none" &&
          page.status !== "draft"
        ) {
          return null; // 표시할 게 하나도 없으면 메타 숨김
        }
        return (
          <div className="page-view-meta">
            {/*
              원본 주소는 DS Tooltip이 아니라 네이티브 title로 붙인다 — Tooltip은 포커스 가능한
              트리거 전용이고(components/TruncatedText 머리말), 이 자리는 텍스트 한 조각이다.
            */}
            {importedAuthor ? (
              <span className="page-view-imported" title={page.importedSourceUrl ?? undefined}>
                <Avatar name={importedAuthor} color="auto" size="small" />
                이관됨 · {importedAuthor}
              </span>
            ) : editorName ? (
              // 마지막 편집자 → 사람 프로필(F-07). 아바타와 이름이 한 링크다(컨플루언스 바이라인과 같다)
              <PersonLink userId={page.updatedBy} name={editorName} className="page-view-person">
                <Avatar name={editorName} color="auto" size="small" aria-hidden="true" />
                <span>{editorName}</span>
              </PersonLink>
            ) : null}
            {updatedLabel ? <span>{updatedLabel} 수정</span> : null}
            {views !== null ? <span>조회 {views}회</span> : null}
            {ownerName ? (
              <PersonLink userId={page.ownerId} name={ownerName} className="page-view-owner">
                <Avatar name={ownerName} color="auto" size="small" aria-hidden="true" />
                소유자 {ownerName}
              </PersonLink>
            ) : null}
            {/* 초안은 작성자(와 관리자)만 본다 — 게시 전이라는 것과 누구에게 보이는지를 함께 알린다 */}
            {page.status === "draft" ? <DraftBadge createdBy={page.createdBy} className="page-view-badge" /> : null}
            {/* 검증 배지 — 본문 `:status` 지시자와 같은 결(DS Lozenge)이라 한 화면에서 이질감이 없다 */}
            {verified === "verified" ? (
              <Lozenge appearance="success" className="page-view-badge">
                검증됨{untilLabel ? ` · ~${untilLabel}` : ""}
              </Lozenge>
            ) : null}
            {verified === "expired" ? (
              <Lozenge appearance="warning" className="page-view-badge">
                검증 만료
              </Lozenge>
            ) : null}
            {/* 색이 아니라 글자로 알린다(WCAG 1.4.1) — 만료 배지 옆에도 함께 붙을 수 있다 */}
            {editedSince ? (
              <Lozenge appearance="neutral" className="page-view-badge">
                검증 후 수정됨
              </Lozenge>
            ) : null}
          </div>
        );
      })()}
      {/* 보관된 문서(W23) — 읽히지만 고칠 수 없다는 것을 본문 위에서 알린다 */}
      {page.archivedAt ? (
        <Banner
          variant="info"
          action={
            readOnly ? undefined : { label: "보관 해제", onClick: () => void handleArchiveToggle() }
          }
        >
          보관된 문서입니다. 트리와 검색에서 빠져 있고, 편집하려면 보관을 해제해야 합니다.
        </Banner>
      ) : null}
      {/* 본문에 명시 목차(::toc)가 있으면 자동 목차는 숨긴다 — 같은 목차가 두 번 보이는 중복 방지 */}
      {!/^\s*::toc\s*$/m.test(page.body) && <TableOfContents markdown={page.body} />}
      {/*
        인라인 댓글이 하이라이트를 심을 대상 — 렌더된 본문 DOM이 앵커 기준이다(W21-4).
        대화 상자는 이 스코프를 기준으로 그 줄 오른쪽에 절대 배치된다(W23).
      */}
      <div className="inline-comment-scope">
        <div ref={bodyRef}>
          <MarkdownView
            markdown={page.body}
            spaceId={space.id}
            // 본문 첨부 칩·동영상/오디오의 메타는 이 문서의 첨부 목록에서 읽는다(N9)
            pageId={page.id}
            // 보관 중엔 편집이 막힌다 — 체크박스도 읽기 전용으로 둔다(읽기 전용 인스턴스도 같다)
            onTaskToggle={page.archivedAt || readOnly ? undefined : handleTaskToggle}
            onDecorationsChange={bumpDecorations}
          />
        </div>
        <InlineCommentLayer
          pageId={page.id}
          body={page.body}
          users={users}
          bodyRef={bodyRef}
          decorations={decorations}
        />
      </div>
      {/* 본문 바로 아래 — 다 읽고 나서 누르는 자리다(W23). 리액션은 곧 쓰기라 읽기 전용에선 없다 */}
      {readOnly ? null : <PageReactions pageId={page.id} />}
      <PageLabels pageId={page.id} spaceId={space.id} />
      <ChildPages currentPageId={page.id} spaceId={space.id} />
      <PageAttachments pageId={page.id} body={page.body} />
      <Backlinks pageId={page.id} spaceId={space.id} />
      <CommentSection pageId={page.id} users={users} />
    </article>
    </>
  );
}
