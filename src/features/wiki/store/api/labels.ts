// 라벨·백링크(백엔드 어댑터).
import { sharedApiFetch } from "../apiClient";
import { type TreeItemDto, mapPageTree, toBackendId } from "../mapping";
import type { LabelCount, ListSlice, Page, SliceQuery } from "../types";
import { collectAll, json, jsonSlice, withSlice } from "./http";

export async function listLabels(pageId: string): Promise<string[]> {
  return json<string[]>(await sharedApiFetch(`/api/wiki/pages/${toBackendId(pageId)}/labels`));
}

export async function setLabels(pageId: string, labels: string[]): Promise<string[]> {
  return json<string[]>(
    await sharedApiFetch(`/api/wiki/pages/${toBackendId(pageId)}/labels`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ labels }),
    }),
  );
}

/**
 * 접근 가능한 스페이스 전체의 라벨 후보 — 검색 화면의 라벨 필터 자동완성.
 * 검색 엔진을 타지 않으므로 OpenSearch 배포와 라이트 배포가 같은 답을 낸다.
 */
export async function suggestLabels(query: string): Promise<LabelCount[]> {
  return json<LabelCount[]>(
    await sharedApiFetch(`/api/wiki/labels?q=${encodeURIComponent(query.trim())}`));
}

export async function listSpaceLabels(spaceId: string): Promise<LabelCount[]> {
  return json<LabelCount[]>(
    await sharedApiFetch(`/api/wiki/spaces/${toBackendId(spaceId)}/labels`));
}

/** 라벨별 페이지 쪽 크기 상한(백엔드 LabelController). */
const LABEL_PAGES_MAX_LIMIT = 500;

function labelPagesPath(spaceId: string, name: string): string {
  return `/api/wiki/spaces/${toBackendId(spaceId)}/labels/${encodeURIComponent(name)}/pages`;
}

async function labelPageSlice(path: string): Promise<ListSlice<Page>> {
  const slice = await jsonSlice<TreeItemDto>(await sharedApiFetch(path));
  return { ...slice, items: mapPageTree(slice.items) };
}

/** 전량 — 매크로(라벨별 목록·속성 보고서)가 쓴다. 안전 상한에서 잘리면 커서로 이어 읽는다(WIKI-4). */
export async function listPagesWithLabel(spaceId: string, name: string): Promise<Page[]> {
  const path = labelPagesPath(spaceId, name);
  return collectAll((cursor) =>
    labelPageSlice(withSlice(path, cursor ? { cursor, limit: LABEL_PAGES_MAX_LIMIT } : undefined)));
}

/** 라벨별 페이지 한 쪽(WIKI-4) — 라벨 화면의 "더 보기". */
export async function listPagesWithLabelSlice(
  spaceId: string,
  name: string,
  query: SliceQuery,
): Promise<ListSlice<Page>> {
  return labelPageSlice(withSlice(labelPagesPath(spaceId, name), query));
}

export async function listBacklinks(pageId: string): Promise<Page[]> {
  const items = await json<TreeItemDto[]>(
    await sharedApiFetch(`/api/wiki/pages/${toBackendId(pageId)}/backlinks`));
  return mapPageTree(items);
}

/* ── 휴지통(W21-1) ───────────────────────────────────────── */
