import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageNode } from "../store/types";
import { listAncestors, listChildrenSlice, listPagesByIds } from "../store/wikiStore";

/**
 * 지연 로딩 페이지 트리(2026-08-29).
 *
 * 예전에는 스페이스에 들어가는 순간 그 스페이스의 **전 페이지**를 받아 사이드바를 그렸다.
 * 문서가 수만 건이 되면 사이드바 한 번 여는 데 전량이 실린다.
 *
 * 지금은 최상위만 먼저 받고, 펼칠 때 그 아래 한 단계를 받는다. 화살표는 서버가 준
 * `childCount`로 그린다 — 자식을 받아보지 않고도 "펼칠 게 있는지"를 알아야 하기 때문이다.
 *
 * 깊은 링크로 들어오면(`/pages/손자`) 조상 체인을 받아 그 자리까지만 펼친다.
 *
 * 넓은 폴더(WIKI-4): 한 부모 아래를 {@link TREE_PAGE_LIMIT}개씩 받고, 서버가 다음 커서를 주면 그 자리에
 * "더 보기"를 둔다. 옛 서버는 쪽 파라미터를 무시하고 전부 주며 커서가 없다 — 예전과 같다.
 */
export interface SpaceTree {
  /** 지금까지 로드한 노드(평면). 트리 모양은 parentId로 만든다. */
  nodes: PageNode[];
  /** 펼쳐진 노드 id. 루트는 항상 보이므로 여기 없다. */
  expanded: Set<string>;
  /** 최초 루트 로딩 중 */
  loading: boolean;
  error: string | null;
  toggle: (id: string) => void;
  /** 그 페이지가 트리에 보이도록 조상 체인을 펼친다(깊은 링크 진입). */
  reveal: (pageId: string) => Promise<void>;
  /** 생성·이동·삭제 후 — 이미 펼쳐 둔 자리만 다시 읽는다(전량 재조회가 아니다). */
  refresh: () => Promise<void>;
  /** 아직 덜 읽은 자식이 있는 부모(루트는 ""). "더 보기" 표시용. */
  moreParents: ReadonlySet<string>;
  /** 그 부모 아래 다음 쪽을 읽는다(null = 루트). */
  loadMore: (parentId: string | null) => Promise<void>;
  /** "더 보기" 진행 중인 부모(루트는 ""). */
  loadingMore: ReadonlySet<string>;
}

/** 한 부모 아래를 한 번에 받는 수 — 넓은 폴더도 사이드바 첫 그리기는 이만큼이다. */
export const TREE_PAGE_LIMIT = 200;
/** 서버 쪽 크기 상한(TreeController) — 새로 고침은 이미 읽은 만큼을 한 번에 다시 묻되 이걸 넘지 않는다. */
const TREE_MAX_LIMIT = 500;
/** 깊은 링크의 대상이 넓은 폴더 뒤쪽에 있으면 찾을 때까지 이어 읽는 최대 쪽 수. */
const REVEAL_MAX_PAGES = 20;

/** 루트를 나타내는 키 — Map은 null 키를 쓸 수 있지만 직렬화·비교가 헷갈려 문자열로 고정한다. */
const ROOT = "";

interface TreeGeneration {
  spaceId: string | null;
  loadedParents: Set<string>;
  pendingChildren: Map<string, Promise<void>>;
  expanded: Set<string>;
  /** 부모별 다음 커서 — 있으면 그 아래가 덜 읽혔다. */
  cursors: Map<string, string>;
  /** 부모별 지금까지 읽은 자식 수 — 새로 고침이 "더 보기"로 늘린 범위를 잃지 않게. */
  loadedCounts: Map<string, number>;
  /** 받은 적 있는 노드 id — 깊은 링크가 넓은 폴더 뒤쪽을 찾을 때 상태를 거치지 않고 본다. */
  knownIds: Set<string>;
}

export function useSpaceTree(spaceId: string | null): SpaceTree {
  const [nodesById, setNodesById] = useState<Map<string, PageNode>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [moreParents, setMoreParents] = useState<ReadonlySet<string>>(new Set());
  const [loadingMore, setLoadingMore] = useState<ReadonlySet<string>>(new Set());
  // 요청·캐시는 스페이스 진입마다 분리한다. 같은 스페이스로 돌아와도 이전 응답을 섞지 않는다.
  const generation = useRef<TreeGeneration | null>(null);

  const syncCursor = useCallback((scope: TreeGeneration, parentKey: string, cursor: string | null) => {
    if (cursor === null) scope.cursors.delete(parentKey);
    else scope.cursors.set(parentKey, cursor);
    if (generation.current === scope) setMoreParents(new Set(scope.cursors.keys()));
  }, []);

  const clearLoadingMore = useCallback((scope: TreeGeneration, key: string) => {
    if (generation.current !== scope) return;
    setLoadingMore((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }, []);

  /** append=false면 그 부모 아래를 이 응답으로 갈아 끼운다(첫 쪽·새로 고침), true면 뒤에 붙인다("더 보기"). */
  const mergeNodes = useCallback((scope: TreeGeneration, parentKey: string, children: PageNode[], append = false) => {
    scope.loadedParents.add(parentKey);
    scope.loadedCounts.set(parentKey, (append ? scope.loadedCounts.get(parentKey) ?? 0 : 0) + children.length);
    for (const child of children) scope.knownIds.add(child.id);
    setNodesById((prev) => {
      if (generation.current !== scope) return prev;
      const next = new Map(prev);
      // 이 부모 아래에서 사라진 노드는 걷어낸다 — 다른 곳에서 지워졌을 수 있다.
      if (!append) {
        for (const [id, node] of prev) {
          if ((node.parentId ?? ROOT) === parentKey) next.delete(id);
        }
      }
      for (const child of children) next.set(child.id, child);
      return next;
    });
  }, []);

  const loadChildren = useCallback(
    (scope: TreeGeneration, parentId: string | null, force = false): Promise<void> => {
      if (!scope.spaceId || generation.current !== scope) return Promise.resolve();
      const key = parentId ?? ROOT;
      if (!force) {
        const pending = scope.pendingChildren.get(key);
        if (pending) return pending;
        if (scope.loadedParents.has(key)) return Promise.resolve();
      }
      // 새로 고침은 "더 보기"로 늘려 둔 범위까지 한 번에 다시 읽는다(상한 안에서).
      const limit = force
        ? Math.min(TREE_MAX_LIMIT, Math.max(TREE_PAGE_LIMIT, scope.loadedCounts.get(key) ?? 0))
        : TREE_PAGE_LIMIT;
      const request: Promise<void> = listChildrenSlice(scope.spaceId, parentId, { limit })
        .then((slice) => {
          // 변경 후 refresh가 먼저 끝났다면 변경 전 응답으로 되돌리지 않는다.
          if (generation.current !== scope || scope.pendingChildren.get(key) !== request) return;
          mergeNodes(scope, key, slice.items);
          syncCursor(scope, key, slice.nextCursor);
          if (key === ROOT) setError(null);
        })
        .catch((e: unknown) => {
          if (
            generation.current === scope &&
            scope.pendingChildren.get(key) === request &&
            key === ROOT &&
            !scope.loadedParents.has(ROOT)
          ) {
            setError(e instanceof Error ? e.message : String(e));
          }
          throw e;
        })
        .finally(() => {
          if (scope.pendingChildren.get(key) !== request) return;
          scope.pendingChildren.delete(key);
          if (generation.current === scope && key === ROOT) setLoading(false);
        });
      // 새로 고침이 진행 중이던 "더 보기"를 대신한다 — 밀려난 요청의 finally는 정리하지 않으므로 여기서 푼다
      if (force && scope.pendingChildren.has(key)) clearLoadingMore(scope, key);
      scope.pendingChildren.set(key, request);
      return request;
    },
    [mergeNodes, syncCursor, clearLoadingMore],
  );

  /** 다음 쪽 — 같은 부모의 "더 보기"가 겹쳐 눌려도 한 번만 묻는다. */
  const loadMoreIn = useCallback(
    async (scope: TreeGeneration, parentId: string | null): Promise<void> => {
      const key = parentId ?? ROOT;
      const cursor = scope.cursors.get(key);
      if (!scope.spaceId || cursor === undefined || generation.current !== scope) return;
      const pending = scope.pendingChildren.get(key);
      if (pending) return pending;
      const request: Promise<void> = listChildrenSlice(scope.spaceId, parentId, { cursor, limit: TREE_PAGE_LIMIT })
        .then((slice) => {
          if (generation.current !== scope || scope.pendingChildren.get(key) !== request) return;
          mergeNodes(scope, key, slice.items, true);
          syncCursor(scope, key, slice.nextCursor);
        })
        .finally(() => {
          if (scope.pendingChildren.get(key) !== request) return;
          scope.pendingChildren.delete(key);
          clearLoadingMore(scope, key);
        });
      scope.pendingChildren.set(key, request);
      setLoadingMore((prev) => new Set(prev).add(key));
      return request;
    },
    [mergeNodes, syncCursor, clearLoadingMore],
  );

  // 스페이스가 바뀌면 처음부터 — 이전 스페이스의 노드가 남으면 남의 트리가 섞인다.
  useEffect(() => {
    const scope: TreeGeneration = {
      spaceId,
      loadedParents: new Set(),
      pendingChildren: new Map(),
      expanded: new Set(),
      cursors: new Map(),
      loadedCounts: new Map(),
      knownIds: new Set(),
    };
    generation.current = scope;
    setNodesById(new Map());
    setMoreParents(new Set());
    setLoadingMore(new Set());
    setExpanded(scope.expanded);
    setLoading(Boolean(spaceId));
    setError(null);
    if (spaceId) void loadChildren(scope, null).catch(() => undefined);
    return () => {
      if (generation.current === scope) generation.current = null;
    };
  }, [spaceId, loadChildren]);

  const toggle = useCallback(
    (id: string) => {
      const scope = generation.current;
      if (!spaceId || scope?.spaceId !== spaceId) return;
      const next = new Set(scope.expanded);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        // StrictMode가 state updater를 재실행해도 요청은 한 번만 시작한다.
        // 접었다 펼치거나 reveal과 겹치면 캐시·진행 요청을 함께 재사용한다.
        void loadChildren(scope, id).catch(() => undefined);
      }
      scope.expanded = next;
      setExpanded(next);
    },
    [spaceId, loadChildren],
  );

  const reveal = useCallback(
    async (pageId: string) => {
      const scope = generation.current;
      if (!spaceId || scope?.spaceId !== spaceId) return;
      let chain: PageNode[];
      try {
        chain = await listAncestors(pageId);
      } catch {
        return; // 조상을 모르면 어디를 펼칠지도 모른다 — 루트를 무작정 뒤지지 않는다
      }
      if (generation.current !== scope) return;
      /** 그 가지에서 wanted가 보일 때까지 다음 쪽을 읽는다. 실패하면 멈춘다(같은 쪽을 곧바로 다시 묻지 않는다 —
       * 429 재시도까지 곱해진다). 커서는 남아 사용자가 "더 보기"로 다시 시도한다. */
      const followUntil = async (key: string, parentId: string | null, wanted: string) => {
        for (
          let round = 0;
          round < REVEAL_MAX_PAGES && !scope.knownIds.has(wanted) && scope.cursors.has(key);
          round++
        ) {
          try {
            await loadMoreIn(scope, parentId);
          } catch {
            return;
          }
          if (generation.current !== scope) return;
        }
      };
      // 루트도 같다: 최상위 문서나 최상위 조상이 루트 첫 쪽 뒤에 있으면 루트의 다음 쪽을 읽어야 보인다.
      // 루트 첫 쪽(진입 때 이미 요청 중)을 기다려 펼침을 늦추지 않도록 따로 돈다.
      void loadChildren(scope, null)
        .then(async () => {
          // 조상이 없는 대상이 루트 첫 쪽에 없을 때만 확인한다 — 블로그 글은 트리 밖이라(루트 목록에 없다)
          // 뒤져 봐야 쪽만 끝까지 읽는다. 넓은 스페이스에서 루트를 순회하기 전에 한 번 묻는다 — 본문 없는
          // 메타(by-ids)로 묻는다: 문서 화면이 본문을 따로 받으므로 같은 큰 본문을 두 번 받지 않게.
          if (chain.length === 0 && !scope.knownIds.has(pageId) && scope.cursors.has(ROOT)) {
            const [target] = scope.spaceId
              ? await listPagesByIds(scope.spaceId, [pageId]).catch(() => [] as PageNode[])
              : [];
            if (!target || target.type === "blog" || generation.current !== scope) return;
          }
          await followUntil(ROOT, null, chain[0]?.id ?? pageId);
        })
        .catch(() => undefined);
      // 조상 id는 이미 모두 안다. 각 단계 응답을 기다리지 않고 필요한 가지를 함께 읽는다.
      await Promise.all(chain.map((ancestor) => loadChildren(scope, ancestor.id).catch(() => undefined)));
      if (generation.current !== scope) return;
      // 넓은 폴더의 뒤쪽에 있는 자리면 첫 쪽에 없다 — 다음 단계(또는 대상)가 보일 때까지 그 가지를 이어 읽는다.
      await Promise.all(chain.map((ancestor, index) =>
        followUntil(ancestor.id, ancestor.id, chain[index + 1]?.id ?? pageId)));
      if (generation.current !== scope) return;
      const next = new Set(scope.expanded);
      for (const ancestor of chain) next.add(ancestor.id);
      scope.expanded = next;
      setExpanded(next);
    },
    [spaceId, loadChildren, loadMoreIn],
  );

  const loadMore = useCallback(
    async (parentId: string | null) => {
      const scope = generation.current;
      if (!spaceId || scope?.spaceId !== spaceId) return;
      await loadMoreIn(scope, parentId);
    },
    [spaceId, loadMoreIn],
  );

  const refresh = useCallback(async () => {
    const scope = generation.current;
    if (!spaceId || scope?.spaceId !== spaceId) return;
    const parents = new Set([...scope.loadedParents, ...scope.pendingChildren.keys()]);
    // 변경 직전 진행 중이던 조회도 갱신한다. 열지도 않은 가지는 요청하지 않는다.
    await Promise.all(
      [...parents].map((key) =>
        loadChildren(scope, key === ROOT ? null : key, true).catch(() => undefined),
      ),
    );
  }, [spaceId, loadChildren]);

  const nodes = useMemo(() => [...nodesById.values()], [nodesById]);

  return { nodes, expanded, loading, error, toggle, reveal, refresh, moreParents, loadMore, loadingMore };
}
