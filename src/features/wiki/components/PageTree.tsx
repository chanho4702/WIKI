import { useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router";
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button, Dropdown, Lozenge, useToast } from "@chanho/react";
import { ChevronDown, ChevronRight, Copy, FileText, Folder, FolderInput, Link2, MoreHorizontal, Pencil, Plus, Star } from "lucide-react";
import { contentPathIn } from "../lib/contentPath";
import type { ReactNode } from "react";
import type { PageNode, PageType, Space } from "../store/types";
import { updatePage } from "../store/wikiStore";
import { CopyPageDialog, MovePageDialog, moveWithImpactConfirm } from "./PageMoveCopyDialogs";
import { useConfirm } from "../lib/useConfirm";
import {
  descendantIdsOf,
  dropModeFor,
  resolveDrop,
  type DropMode,
  type FlatDropNode,
} from "./pageTreeDnd";
import { CreateContentMenu } from "./CreateContentMenu";
import { useStarredPages } from "../lib/starredPages";
import { TruncatedText } from "./TruncatedText";
import { useReadOnly } from "../lib/readOnly";

export interface PageTreeProps {
  spaceId: string;
  /** 지금까지 로드한 노드(평면). 지연 트리라 "전부"가 아니다(2026-08-29). */
  pages: PageNode[];
  /** 펼쳐진 노드 id — 펼침이 곧 자식 로딩 트리거라 상태를 부모가 갖는다. */
  expanded: Set<string>;
  /** 펼치기/접기. 부모가 자식을 받아온다. */
  onToggle: (id: string) => void;
  /** 이동 다이얼로그의 "다른 스페이스" 후보 — 생략하면 현재 스페이스 안 이동만 가능 */
  spaces?: Space[];
  /** 드래그로 페이지를 이동한 뒤 호출 — 주어지지 않으면 드래그 비활성 */
  onMoved?: () => void | Promise<void>;
  /** 행의 "+" — 해당 항목의 하위 콘텐츠를 만든다(타입은 드롭다운에서 고른다).
   *  없으면 기존처럼 생성 화면으로 이동한다. */
  onCreateChild?: (type: PageType, parentId: string) => void | Promise<void>;
  /** 아직 덜 읽은 자식이 있는 부모(루트는 "") — 그 목록 끝에 "더 보기"를 둔다(WIKI-4 넓은 폴더). */
  moreParents?: ReadonlySet<string>;
  loadingMore?: ReadonlySet<string>;
  onLoadMore?: (parentId: string | null) => void;
}

interface TreeNode {
  page: PageNode;
  children: TreeNode[];
}

/** parentId 인접 리스트 → 트리. 형제는 position 오름차순. 로드된 것만 들어온다. */
function buildTree(pages: PageNode[]): TreeNode[] {
  const byParent = new Map<string | null, PageNode[]>();
  for (const page of pages) {
    const siblings = byParent.get(page.parentId) ?? [];
    siblings.push(page);
    byParent.set(page.parentId, siblings);
  }
  const toNodes = (parentId: string | null): TreeNode[] =>
    (byParent.get(parentId) ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((page) => ({ page, children: toNodes(page.id) }));
  return toNodes(null);
}

interface FlatNode {
  page: PageNode;
  depth: number;
}

/** 화면에 보이는 순서대로 평탄화 — activeId의 자손은 제외(드래그 중 함께 이동하므로) */
function flattenVisible(
  roots: TreeNode[],
  expanded: Set<string>,
  activeId: string | null,
): FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (nodes: TreeNode[], depth: number) => {
    for (const node of nodes) {
      out.push({ page: node.page, depth });
      // 지연 트리 기본값은 접힘이다 — 펼친 노드의 자식만 보여준다(드래그 중인 노드 제외).
      const showChildren = node.page.id !== activeId && expanded.has(node.page.id);
      if (showChildren) walk(node.children, depth + 1);
    }
  };
  walk(roots, 0);
  return out;
}

/**
 * 드래그 가능한 트리 항목(li). useSortable의 attributes는 li에 role="button"을 붙여
 * 링크/트리 시맨틱을 해치므로 listeners만 스프레드한다(포인터 드래그 전용 — 스펙 4.1).
 */
function SortableRow({
  id,
  dropMode,
  children,
}: {
  id: string;
  /** 이 항목 위에 드롭하면 어떻게 되는지 — 시각 표시(앞/뒤 선, 하위 하이라이트) */
  dropMode: DropMode | null;
  children: ReactNode;
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id });
  const classes = [
    isDragging ? "page-tree-dragging" : null,
    dropMode ? `page-tree-drop-${dropMode}` : null,
  ].filter(Boolean);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={classes.length ? classes.join(" ") : undefined}
      {...listeners}
    >
      {children}
    </li>
  );
}

export function PageTree({
  spaceId,
  pages,
  expanded,
  onToggle,
  spaces,
  onMoved,
  onCreateChild,
  moreParents,
  loadingMore,
  onLoadMore,
}: PageTreeProps) {
  const readOnly = useReadOnly();
  const [activeId, setActiveId] = useState<string | null>(null);
  // 드래그 중 드롭 대상과 의도(앞/뒤/하위) — 시각 표시와 최종 이동이 같은 값을 쓴다
  const [dropIntent, setDropIntent] = useState<{ overId: string; mode: DropMode } | null>(null);
  // 복제·이동 대화상자 대상 (null = 닫힘) — 대화상자 자체는 문서 보기 화면과 공유한다(F-02)
  const [copyTarget, setCopyTarget] = useState<PageNode | null>(null);
  const [moveTarget, setMoveTarget] = useState<PageNode | null>(null);
  // 인라인 이름 바꾸기 — 트리 행의 라벨이 입력으로 바뀐다(모달 아님, 노션/컨플식)
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  /**
   * ⋯ 메뉴에서 "이름 바꾸기"를 고른 행 — 입력은 메뉴가 트리거로 포커스를 되돌린 **뒤**에 연다.
   * 메뉴(Radix)는 닫힘 애니메이션이 끝나 언마운트될 때 트리거에 포커스를 돌려준다. 그보다 먼저 입력을
   * 마운트하면(이전의 setTimeout 0) 그 포커스 복원이 입력을 blur시켜 바로 닫혀 버린다 — 타이머와 복원의
   * 순서는 부하·애니메이션에 따라 바뀌어 간헐적이었다. 그래서 복원(트리거 focus)을 신호로 삼는다.
   */
  const pendingRenameRef = useRef<PageNode | null>(null);
  const { starred: starredPageIds, toggle: toggleStar } = useStarredPages();
  // 드래그 직후 발화하는 클릭 억제 — 억제하지 않으면 드롭할 때 행의 NavLink 클릭이 살아나
  // 그 페이지로 이동해 버려 "구조만 바꿨는데 화면 전체가 리로딩"되는 것처럼 보인다.
  const suppressNavRef = useRef(false);
  const navigate = useNavigate();
  const toast = useToast();
  const { ask, dialog: confirmDialog } = useConfirm(spaceId);
  /**
   * 끌어 옮기기는 한 번에 하나다(WIKI-4). 앞선 이동이 서버 응답·영향 확인을 기다리는 동안 다른 드래그를
   * 받으면 확인 대화상자가 겹치고, 사용자가 어느 이동을 확인하는지 알 수 없다.
   */
  const movingRef = useRef(false);
  const [moving, setMoving] = useState(false);
  const roots = buildTree(pages);
  // 검색 필터 중에는 부분 트리라 위치 계산이 모호하므로 드래그를 끈다 (스펙 4.1)
  const dragEnabled = onMoved !== undefined;
  const flat = flattenVisible(roots, expanded, activeId);
  // 클릭(네비게이션)과 드래그 구분 — 6px 이상 움직여야 드래그 시작
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));


  const dropNodes = (): FlatDropNode[] =>
    flat.map((f) => ({ id: f.page.id, parentId: f.page.parentId, depth: f.depth }));

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragMove = (event: DragMoveEvent) => {
    const { active, over } = event;
    if (!over || String(over.id) === String(active.id)) {
      setDropIntent(null);
      return;
    }
    const overId = String(over.id);
    // 자기 자손 위는 무효 — 표시도 하지 않는다(놓아도 아무 일 없음을 미리 보여준다)
    if (descendantIdsOf(dropNodes(), String(active.id)).has(overId)) {
      setDropIntent(null);
      return;
    }
    const activeRect = active.rect.current.translated;
    if (!activeRect) return;
    const pointerY = activeRect.top + activeRect.height / 2;
    setDropIntent({ overId, mode: dropModeFor(pointerY, over.rect.top, over.rect.height) });
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    const intent = dropIntent;
    setActiveId(null);
    setDropIntent(null);
    // 이 드래그의 pointerup이 만들 클릭 한 번을 무효화한다(클릭이 안 오는 경우 대비 타이머 해제)
    suppressNavRef.current = true;
    setTimeout(() => {
      suppressNavRef.current = false;
    }, 120);
    if (!over || !intent || intent.overId !== String(over.id)) return;
    const drop = resolveDrop(dropNodes(), String(active.id), intent.overId, intent.mode);
    if (!drop) return;
    if (movingRef.current) {
      toast({ title: "앞선 이동을 처리하는 중입니다 — 끝난 뒤 다시 옮겨 주세요", appearance: "info" });
      return;
    }
    const title = pages.find((p) => p.id === String(active.id))?.title ?? "";
    movingRef.current = true;
    setMoving(true);
    try {
      if (!(await moveWithImpactConfirm(String(active.id), drop, ask, title))) return; // 사용자가 취소
    } catch (error) {
      toast({
        title: "페이지 이동 실패",
        description: error instanceof Error ? error.message : String(error),
        appearance: "danger",
      });
      return;
    } finally {
      movingRef.current = false;
      setMoving(false);
    }
    // 이동은 이미 성공했으므로 리로드 실패를 이동 실패로 오표시하지 않는다
    try {
      await onMoved?.();
    } catch (error) {
      toast({
        title: "트리 새로고침 실패",
        description: error instanceof Error ? error.message : String(error),
        appearance: "danger",
      });
    }
  };

  /** 링크 복사 — 게이트웨이 뒤 실제 주소(base "/wiki" 포함)를 클립보드에 넣는다. */
  const handleCopyLink = async (page: PageNode) => {
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    const url = `${window.location.origin}${base}${contentPathIn(spaceId, page)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "링크를 복사했습니다", appearance: "success" });
    } catch {
      toast({ title: "링크 복사에 실패했습니다", description: url, appearance: "danger" });
    }
  };

  /** 인라인 이름 확정 — 빈 제목이면 취소와 동일(원래 이름 유지). */
  const commitRename = async (page: PageNode) => {
    const next = renameValue.trim();
    setRenameId(null);
    if (!next || next === page.title || renaming) return;
    setRenaming(true);
    try {
      await updatePage(page.id, { title: next });
    } catch (e) {
      toast({
        title: "이름 바꾸기 실패",
        description: e instanceof Error ? e.message : undefined,
        appearance: "danger",
      });
      setRenaming(false);
      return;
    }
    setRenaming(false);
    try {
      await onMoved?.();
    } catch {
      /* 이름은 이미 바뀜 — 새로고침 실패는 다음 로드에서 해소된다 */
    }
  };

  /** 대상 위치에서 뺄 자기 자손 — 로드된 범위로 계산한다(최종 순환 거부는 서버 몫). */
  const moveExcludeIds = (page: PageNode): Set<string> => {
    const excluded = descendantIdsOf(
      pages.map((p) => ({ id: p.id, parentId: p.parentId, depth: 0 })),
      page.id,
    );
    excluded.add(page.id);
    return excluded;
  };

  /** 넓은 폴더의 다음 쪽 — 행이 아니라 목록 끝의 버튼이다(드래그 대상·정렬 항목에 끼지 않는다). */
  const moreRow = (parentId: string | null, parentTitle: string | null) => {
    const key = parentId ?? "";
    if (!onLoadMore || !moreParents?.has(key)) return null;
    return (
      <li className="page-tree-more">
        <Button
          variant="subtle"
          size="small"
          loading={loadingMore?.has(key)}
          iconBefore={<ChevronDown size={14} aria-hidden="true" />}
          aria-label={parentTitle ? `${parentTitle} 하위 더 보기` : "최상위 문서 더 보기"}
          onClick={() => onLoadMore(parentId)}
        >
          더 보기
        </Button>
      </li>
    );
  };

  const renderNodes = (nodes: TreeNode[], parent: PageNode | null = null) => (
    <ul className="page-tree-list">
      {nodes.map(({ page, children }) => {
        // 드래그 중인 노드의 자손은 임시로 접는다 (스펙 4.1) — flattenVisible의 제외와 일치,
        // 자손 위 드롭(무효)을 시각적으로도 차단한다
        const isExpanded = page.id !== activeId && expanded.has(page.id);
        const row = (
          <>
            <div className="page-tree-row">
              {/* 화살표는 서버가 준 childCount로 그린다 — 자식을 받아보기 전에도 알아야 한다 */}
              {page.childCount > 0 ? (
                <button
                  type="button"
                  className="page-tree-toggle"
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded ? `${page.title} 하위 접기` : `${page.title} 하위 펼치기`
                  }
                  onClick={() => onToggle(page.id)}
                >
                  <ChevronRight className="page-tree-toggle-icon" size={14} aria-hidden="true" />
                </button>
              ) : (
                <span className="page-tree-toggle-spacer" aria-hidden="true" />
              )}
              {renameId === page.id ? (
                <span className="page-tree-rename">
                  {page.icon ? (
                    <span className="page-tree-emoji" aria-hidden="true">{page.icon}</span>
                  ) : page.type === "folder" ? (
                    <Folder className="page-tree-icon" size={16} aria-hidden="true" />
                  ) : (
                    <FileText className="page-tree-icon" size={16} aria-hidden="true" />
                  )}
                  <input
                    className="page-tree-rename-input"
                    aria-label={`${page.title} 이름 바꾸기`}
                    value={renameValue}
                    autoFocus
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitRename(page);
                      if (e.key === "Escape") setRenameId(null);
                    }}
                    onBlur={() => void commitRename(page)}
                  />
                </span>
              ) : (
              <NavLink
                to={contentPathIn(spaceId, page)}
                onClick={(e) => {
                  if (suppressNavRef.current) {
                    e.preventDefault();
                    suppressNavRef.current = false;
                  }
                }}
              >
                {/* 폴더/문서 구분 — 아이콘만으로는 색약·저시력 사용자가 구분하기 어려우므로
                  * 접근 이름에도 "폴더"를 넣는다(WCAG 1.4.1 색·형태 단독 의존 금지). */}
                {page.icon ? (
                  <span className="page-tree-emoji" aria-hidden="true">{page.icon}</span>
                ) : page.type === "folder" ? (
                  <Folder className="page-tree-icon" size={16} aria-hidden="true" />
                ) : (
                  <FileText className="page-tree-icon" size={16} aria-hidden="true" />
                )}
                <TruncatedText className="page-tree-label" text={page.title} />
                {page.type === "folder" ? (
                  <span className="wiki-visually-hidden"> (폴더)</span>
                ) : null}
                {/* 아직 게시되지 않은 문서 — 캡처(07-26-편집구조_레이아웃.png)의 "초안" 배지.
                  * 링크의 접근 이름에 포함되므로 스크린리더에도 함께 읽힌다. */}
                {/* 초안은 작성자(와 관리자)만 본다 — 트리는 폭이 좁아 짧은 배지에 설명을 툴팁으로 붙인다 */}
                {page.status === "draft" ? (
                  <Lozenge appearance="info" title="게시 전 초안 — 작성자만 볼 수 있습니다">초안</Lozenge>
                ) : null}
              </NavLink>
              )}
              {/* NavLink의 형제 — 링크 안에 버튼 중첩 금지.
                * 하위로 폴더도 만들 수 있어야 해서 드롭다운으로 연다 — 전에는 페이지만 됐다. */}
              {/* 읽기 전용에서는 생성 경로가 없다 — 폴백(생성 화면으로 이동)도 띄우지 않는다.
                * 여기서 폴백이 남으면 트리에 유일하게 살아남은 "+"가 되어 더 눈에 띈다. */}
              {readOnly ? null : onCreateChild ? (
                <CreateContentMenu
                  trigger={
                    <button
                      type="button"
                      className="page-tree-add"
                      aria-label={`${page.title} 하위 콘텐츠 추가`}
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                  }
                  onSelect={(type) => void onCreateChild(type, page.id)}
                />
              ) : (
                <button
                  type="button"
                  className="page-tree-add"
                  aria-label={`${page.title} 하위 페이지 추가`}
                  onClick={() => navigate(`/spaces/${spaceId}/pages/new?parent=${page.id}`)}
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
              )}
              {onMoved ? (
                <Dropdown
                  trigger={
                    <button
                      type="button"
                      className="page-tree-add"
                      aria-label={`${page.title} 더보기`}
                      onFocus={() => {
                        const pending = pendingRenameRef.current;
                        if (!pending || pending.id !== page.id) return;
                        pendingRenameRef.current = null;
                        setRenameValue(pending.title);
                        setRenameId(pending.id);
                      }}
                    >
                      <MoreHorizontal size={14} aria-hidden="true" />
                    </button>
                  }
                  items={[
                    {
                      label: "이름 바꾸기",
                      icon: <Pencil size={16} aria-hidden="true" />,
                      onSelect: () => {
                        // 입력은 트리거 onFocus(메뉴의 포커스 복원)에서 연다 — pendingRenameRef 주석 참고
                        pendingRenameRef.current = page;
                      },
                    },
                    {
                      label: "링크 복사",
                      icon: <Link2 size={16} aria-hidden="true" />,
                      onSelect: () => void handleCopyLink(page),
                    },
                    {
                      label: starredPageIds.includes(page.id) ? "별표 해제" : "별표 표시",
                      icon: (
                        <Star
                          size={16}
                          aria-hidden="true"
                          fill={starredPageIds.includes(page.id) ? "currentColor" : "none"}
                        />
                      ),
                      onSelect: () =>
                        toggleStar({
                          id: page.id,
                          spaceId,
                          title: page.title,
                          icon: page.icon,
                          type: page.type,
                        }),
                    },
                    {
                      label: "복제",
                      icon: <Copy size={16} aria-hidden="true" />,
                      onSelect: () => setCopyTarget(page),
                    },
                    {
                      label: "이동…",
                      icon: <FolderInput size={16} aria-hidden="true" />,
                      onSelect: () => setMoveTarget(page),
                    },
                  ]}
                />
              ) : null}
            </div>
            {/* 첫 쪽이 권한 필터로 통째로 비어도 커서가 있으면 "더 보기"만 있는 가지로 그린다 */}
            {isExpanded && (children.length > 0 || moreParents?.has(page.id)) ? renderNodes(children, page) : null}
          </>
        );
        return dragEnabled ? (
          <SortableRow
            key={page.id}
            id={page.id}
            dropMode={dropIntent?.overId === page.id ? dropIntent.mode : null}
          >
            {row}
          </SortableRow>
        ) : (
          <li key={page.id}>{row}</li>
        );
      })}
      {moreRow(parent?.id ?? null, parent?.title ?? null)}
    </ul>
  );

  if (roots.length === 0 && !(onLoadMore && moreParents?.has(""))) {
    return <p className="page-tree-empty">페이지 없음</p>;
  }
  return (
    <nav className="page-tree" aria-label="페이지 트리" aria-busy={moving || undefined}>
      {dragEnabled ? (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragMove={handleDragMove}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={flat.map((f) => f.page.id)}
            strategy={verticalListSortingStrategy}
          >
            {renderNodes(roots)}
          </SortableContext>
        </DndContext>
      ) : (
        renderNodes(roots)
      )}
      <CopyPageDialog
        page={copyTarget}
        spaceId={spaceId}
        spaces={spaces ?? []}
        onClose={() => setCopyTarget(null)}
        onCopied={() => onMoved?.()}
      />
      <MovePageDialog
        page={moveTarget}
        spaceId={spaceId}
        spaces={spaces ?? []}
        excludeIds={moveTarget ? moveExcludeIds(moveTarget) : undefined}
        onClose={() => setMoveTarget(null)}
        onMoved={() => onMoved?.()}
      />
      {/* 끌어 옮기기의 보기 제한 영향 확인(W18) */}
      {confirmDialog}
    </nav>
  );
}
