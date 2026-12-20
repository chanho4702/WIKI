// 지연 트리 조회 — 자식·조상·후손·제목·최근·id 묶음(백엔드 어댑터).
import { sharedApiFetch } from "../apiClient";
import { type PageNodeDto, mapPageNode, toBackendId } from "../mapping";
import type { ListSlice, PageNode, PagePath, SliceQuery } from "../types";
import { collectAll, json, jsonSlice, withSlice } from "./http";

async function nodes(path: string): Promise<PageNode[]> {
  const rows = await json<PageNodeDto[]>(await sharedApiFetch(path));
  return rows.map(mapPageNode);
}

/** 쪽 크기 상한(백엔드 TreeController) — 전량 함수가 이어 읽을 때 왕복을 줄이려 상한으로 묻는다. */
const CHILDREN_MAX_LIMIT = 500;
const DESCENDANTS_MAX_LIMIT = 1000;

async function nodeSlice(path: string): Promise<ListSlice<PageNode>> {
  const slice = await jsonSlice<PageNodeDto>(await sharedApiFetch(path));
  return { ...slice, items: slice.items.map(mapPageNode) };
}

function childrenPath(spaceId: string, parentId: string | null): string {
  const query = parentId === null ? "" : `?parentId=${toBackendId(parentId)}`;
  return `/api/wiki/spaces/${toBackendId(spaceId)}/pages/children${query}`;
}

/** 전량(옛 계약) — 서버가 안전 상한에서 자르면 커서로 끝까지 이어 읽는다. */
export async function listChildren(
  spaceId: string,
  parentId: string | null = null,
): Promise<PageNode[]> {
  return collectAll((cursor) =>
    nodeSlice(withSlice(childrenPath(spaceId, parentId), cursor ? { cursor, limit: CHILDREN_MAX_LIMIT } : undefined)));
}

/** 직계 자식 한 쪽(WIKI-4) — 지연 트리의 "더 보기". 옛 서버는 파라미터를 무시하고 전부 준다(커서 없음). */
export async function listChildrenSlice(
  spaceId: string,
  parentId: string | null,
  query: SliceQuery,
): Promise<ListSlice<PageNode>> {
  return nodeSlice(withSlice(childrenPath(spaceId, parentId), query));
}

export async function listAncestors(pageId: string): Promise<PageNode[]> {
  return nodes(`/api/wiki/pages/${toBackendId(pageId)}/ancestors`);
}

export async function listDescendants(pageId: string): Promise<PageNode[]> {
  const path = `/api/wiki/pages/${toBackendId(pageId)}/descendants`;
  return collectAll((cursor) =>
    nodeSlice(withSlice(path, cursor ? { cursor, limit: DESCENDANTS_MAX_LIMIT } : undefined)));
}

export async function lookupPagesByTitle(spaceId: string, titles: string[]): Promise<PageNode[]> {
  const wanted = titles.map((t) => t.trim()).filter((t) => t.length > 0);
  if (wanted.length === 0) return [];
  const query = wanted.map((t) => `title=${encodeURIComponent(t)}`).join("&");
  return nodes(`/api/wiki/spaces/${toBackendId(spaceId)}/pages/lookup?${query}`);
}

export async function listRecentlyUpdated(spaceId: string, limit = 8): Promise<PageNode[]> {
  return nodes(`/api/wiki/spaces/${toBackendId(spaceId)}/pages/recent?limit=${limit}`);
}

export async function listPagesByIds(spaceId: string, ids: string[]): Promise<PageNode[]> {
  if (ids.length === 0) return [];
  const query = ids.map((id) => `id=${toBackendId(id)}`).join("&");
  return nodes(`/api/wiki/spaces/${toBackendId(spaceId)}/pages/by-ids?${query}`);
}

export async function searchPageTitles(spaceId: string, query: string): Promise<PageNode[]> {
  const q = query.trim();
  if (!q) return [];
  return nodes(`/api/wiki/spaces/${toBackendId(spaceId)}/pages/search?q=${encodeURIComponent(q)}`);
}

/* ── 라벨·백링크(W21-2) ──────────────────────────────────── */

/** 검색 결과가 "어디에 있는 문서인지" 그리려고 여러 페이지의 조상 경로를 한 번에 받는다. */
export async function listPagePaths(pageIds: string[]): Promise<PagePath[]> {
  if (pageIds.length === 0) return [];
  const query = pageIds.map((id) => `id=${toBackendId(id)}`).join("&");
  const rows = await json<Array<{ id: number | string; titles: string[] }>>(
    await sharedApiFetch(`/api/wiki/pages/paths?${query}`));
  return rows.map((row) => ({ id: String(row.id), titles: row.titles ?? [] }));
}
