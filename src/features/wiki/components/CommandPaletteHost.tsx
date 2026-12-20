import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { CommandPalette } from "@chanho/react";
import type { CommandItem } from "@chanho/react";
import {
  Bell,
  CheckSquare,
  Clock,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  Home,
  Keyboard,
  LayoutGrid,
  Moon,
  Search,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import type { PageType, SearchHit, Space } from "../store/types";
import { getPage, listRecentPages, searchContent } from "../store/wikiStore";
import { getRecentVisits } from "../lib/recentVisits";
import { contentPathIn } from "../lib/contentPath";

/** 팔레트를 열 때 보이는 최근 문서 수 */
const RECENT_LIMIT = 5;
/** 문서 검색 결과 수 */
const SEARCH_LIMIT = 8;
const SEARCH_DEBOUNCE_MS = 200;
const SEARCH_GROUP = "문서 검색 결과";
const FULL_SEARCH_GROUP = "검색";

interface PageEntry {
  id: string;
  spaceId: string;
  title: string;
  type: PageType;
  spaceName: string | null;
}

export interface CommandPaletteHostProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  /** 지금 보고 있는 스페이스(스페이스 라우트에서만) — "전체 검색"을 그 스페이스로 좁혀 시작한다 */
  currentSpaceId: string | null;
  /** 공개 문서(읽기 전용) 인스턴스 — 이동·검색·테마·도움말만 남긴다(쓰기·개인 화면 명령 없음) */
  readOnly: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onShowShortcuts: () => void;
  /** 새 문서 — 스페이스 안이면 바로 만들고, 밖이면 위치 지정 다이얼로그. 읽기 전용이면 없다. */
  onCreatePage?: () => void;
  onCreateSpace?: () => void;
}

function pageIcon(type: PageType) {
  return type === "folder" ? <Folder size={16} aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />;
}

function hitEntry(hit: SearchHit): PageEntry | null {
  if (hit.docType !== "PAGE" || !hit.title) return null;
  return {
    id: hit.id,
    spaceId: hit.spaceId,
    title: hit.title,
    type: hit.pageType === "FOLDER" ? "folder" : hit.pageType === "BLOG" ? "blog" : "page",
    spaceName: hit.spaceName || null,
  };
}

/**
 * ⌘K 빠른 검색·명령 팔레트(WIKI-4) — ALM 명령 팔레트와 같은 모델(DS CommandPalette).
 * 열 때 최근 방문 문서를 보이고, 입력하면 문서 제목 검색(통합/라이트 검색, 200ms 디바운스, 늦게 온 응답은
 * 버린다)과 스페이스·명령을 함께 거른다. 끝에는 언제나 "전체 검색"이 있다.
 *
 * 열 때만 지연 로드한다(WikiTopBar) — 닫힌 팔레트는 번들에 싣지 않는다.
 */
export function CommandPaletteHost({
  open,
  onOpenChange,
  spaces,
  currentSpaceId,
  readOnly,
  theme,
  onToggleTheme,
  onShowShortcuts,
  onCreatePage,
  onCreateSpace,
}: CommandPaletteHostProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PageEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [recent, setRecent] = useState<PageEntry[]>([]);
  const searchSeq = useRef(0);

  // 열 때마다 비우고 최근 문서를 다시 읽는다(방문 순서가 바뀐다)
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResults([]);
    let cancelled = false;
    void (async () => {
      // 읽기 전용은 서버 원장이 없다(docs 백엔드 403) — 브라우저 방문 기록으로 간다(GlobalSidebar와 같은 규칙)
      const fromServer = readOnly ? null : await listRecentPages(RECENT_LIMIT).catch(() => null);
      if (fromServer !== null) {
        if (!cancelled) setRecent(fromServer.map((row) => ({ ...row })));
        return;
      }
      const visits = getRecentVisits(RECENT_LIMIT);
      const pages = await Promise.all(visits.map((visit) => getPage(visit.id).catch(() => null)));
      if (cancelled) return;
      setRecent(
        pages.flatMap((page) =>
          page
            ? [{
                id: page.id,
                spaceId: page.spaceId,
                title: page.title,
                type: page.type,
                spaceName: spaces.find((s) => s.id === page.spaceId)?.name ?? null,
              }]
            : [],
        ),
      );
    })();
    return () => {
      cancelled = true;
    };
    // 스페이스 목록이 바뀌어도 열린 팔레트의 최근 목록은 다시 읽지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, readOnly]);

  // 문서 검색 — 입력이 멈추면 서버에 묻는다. 늦게 온 이전 응답은 버린다(순번)
  useEffect(() => {
    const text = query.trim();
    if (!open || !text) {
      searchSeq.current += 1;
      setResults([]);
      setSearching(false);
      setSearchError(false);
      return;
    }
    const seq = ++searchSeq.current;
    // 이전 검색어의 결과를 바로 내린다 — 디바운스·응답 동안 엉뚱한 문서를 Enter로 고르지 않게
    setResults([]);
    setSearchError(false);
    setSearching(true);
    const timer = setTimeout(() => {
      void searchContent({ query: text, size: SEARCH_LIMIT, docTypes: ["PAGE"] })
        .then((found) => {
          if (seq !== searchSeq.current) return;
          setResults(found.hits.flatMap((hit) => hitEntry(hit) ?? []));
          setSearchError(false);
        })
        .catch(() => {
          // 빠른 검색 실패는 팔레트를 막지 않는다 — 명령·"전체 검색"(오류를 자세히 보이는 화면)은 남는다
          if (seq !== searchSeq.current) return;
          setResults([]);
          setSearchError(true);
        })
        .finally(() => {
          if (seq === searchSeq.current) setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, open]);

  const go = (path: string) => navigate(path);
  const pageItem = (entry: PageEntry, group: string, prefix: string): CommandItem => ({
    id: `${prefix}:${entry.id}`,
    group,
    label: entry.title || "제목 없음",
    description: entry.spaceName ?? undefined,
    icon: pageIcon(entry.type),
    onSelect: () => go(contentPathIn(entry.spaceId, entry)),
  });

  const text = query.trim();
  const items: CommandItem[] = [];
  if (text) {
    items.push(...results.map((entry) => pageItem(entry, SEARCH_GROUP, "search")));
    // 결과 자리의 상태 줄 — "전체 검색"이 늘 있어 빈 목록 문구로는 검색 중·실패가 보이지 않는다
    if (searching && results.length === 0) {
      items.push({ id: "search:pending", group: SEARCH_GROUP, label: "문서 검색 중…", disabled: true });
    } else if (searchError) {
      items.push({
        id: "search:failed",
        group: SEARCH_GROUP,
        label: "문서 검색에 실패했습니다 — 전체 검색에서 다시 시도하세요",
        disabled: true,
      });
    }
    const params = new URLSearchParams({ q: text });
    if (currentSpaceId) params.set("space", currentSpaceId);
    items.push({
      id: "search:all",
      group: FULL_SEARCH_GROUP,
      label: `"${text}" 전체 검색`,
      description: currentSpaceId ? "현재 스페이스에서 시작" : "본문·첨부까지 자세히",
      icon: <Search size={16} aria-hidden="true" />,
      onSelect: () => go(`/search?${params.toString()}`),
    });
  } else {
    items.push(...recent.map((entry) => pageItem(entry, "최근 방문", "recent")));
  }

  if (!readOnly) {
    if (onCreatePage) {
      items.push({
        id: "create:page",
        group: "만들기",
        label: "새 문서",
        icon: <FilePlus size={16} aria-hidden="true" />,
        keywords: ["create", "new", "page", "페이지", "만들기"],
        onSelect: onCreatePage,
      });
    }
    if (onCreateSpace) {
      items.push({
        id: "create:space",
        group: "만들기",
        label: "새 스페이스",
        icon: <FolderPlus size={16} aria-hidden="true" />,
        keywords: ["create", "new", "space", "만들기"],
        onSelect: onCreateSpace,
      });
    }
  }

  items.push(
    {
      id: "go:home",
      group: "이동",
      label: "홈",
      icon: <Home size={16} aria-hidden="true" />,
      keywords: ["home"],
      onSelect: () => go("/home"),
    },
    {
      id: "go:spaces",
      group: "이동",
      label: "스페이스 목록",
      icon: <LayoutGrid size={16} aria-hidden="true" />,
      keywords: ["spaces", "디렉토리"],
      onSelect: () => go("/spaces"),
    },
  );
  if (!readOnly) {
    items.push(
      {
        id: "go:tasks",
        group: "이동",
        label: "내 작업",
        icon: <CheckSquare size={16} aria-hidden="true" />,
        keywords: ["tasks", "할 일"],
        onSelect: () => go("/tasks"),
      },
      {
        id: "go:recent",
        group: "이동",
        label: "최근 항목",
        icon: <Clock size={16} aria-hidden="true" />,
        keywords: ["recent", "내 항목"],
        onSelect: () => go("/my/recent"),
      },
      {
        id: "go:notifications",
        group: "이동",
        label: "알림",
        icon: <Bell size={16} aria-hidden="true" />,
        keywords: ["notifications", "알림함"],
        onSelect: () => go("/notifications"),
      },
    );
  }
  items.push({
    id: "go:search",
    group: "이동",
    label: "검색 화면",
    icon: <Search size={16} aria-hidden="true" />,
    keywords: ["search", "찾기"],
    onSelect: () => go("/search"),
  });

  for (const space of spaces) {
    items.push({
      id: `space:${space.id}`,
      group: "스페이스",
      label: space.name,
      description: space.key,
      icon: <LayoutGrid size={16} aria-hidden="true" />,
      keywords: [space.key, "space", "스페이스"],
      onSelect: () => go(`/spaces/${space.id}`),
    });
  }

  items.push({
    id: "settings:theme",
    group: "설정",
    label: theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환",
    icon: theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />,
    keywords: ["theme", "dark", "light", "테마", "다크", "라이트"],
    onSelect: onToggleTheme,
  });
  if (!readOnly) {
    items.push(
      {
        id: "settings:general",
        group: "설정",
        label: "일반 설정",
        icon: <SlidersHorizontal size={16} aria-hidden="true" />,
        keywords: ["settings", "설정"],
        onSelect: () => go("/settings/general"),
      },
      {
        id: "settings:notifications",
        group: "설정",
        label: "알림 설정",
        icon: <Bell size={16} aria-hidden="true" />,
        keywords: ["settings", "notifications", "이메일"],
        onSelect: () => go("/settings/notifications"),
      },
    );
  }
  items.push({
    id: "help:shortcuts",
    group: "도움말",
    label: "단축키 도움말",
    icon: <Keyboard size={16} aria-hidden="true" />,
    keywords: ["shortcuts", "keyboard", "키보드", "단축키"],
    onSelect: onShowShortcuts,
  });

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      items={items}
      label="빠른 검색"
      placeholder="문서 제목, 스페이스, 명령 검색…"
      onQueryChange={setQuery}
      // 서버 검색 결과와 "전체 검색"은 이미 이 검색어로 만든 항목이다 — 다시 거르지 않는다
      filter={(item, q) => item.group === SEARCH_GROUP || item.group === FULL_SEARCH_GROUP || matches(item, q)}
      emptyMessage="결과가 없습니다"
    />
  );
}

function matches(item: CommandItem, text: string): boolean {
  const needle = text.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [item.label, item.description ?? "", ...(item.keywords ?? [])].some((value) =>
    value.toLocaleLowerCase().includes(needle),
  );
}
