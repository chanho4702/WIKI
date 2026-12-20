// 감사 로그·검색 색인 관리(백엔드 어댑터).
import { sharedApiFetch } from "../apiClient";
import { toBackendId } from "../mapping";
import type { AuditEntry, AuditFeedQuery, AuditFeedResult, ReindexJob, SearchIndexStatus } from "../types";
import { json, jsonSlice } from "./http";

/** 스페이스 삭제 기록(V30) — 전역 관리자만. 아니면 403이 그대로 올라온다. */
export async function listSpaceDeletions(): Promise<AuditEntry[]> {
  const rows = await json<Array<{
    id: number | string; action: string; targetType: string; targetId: number | string | null;
    targetLabel: string; detail: string | null; actorId: number | string; createdAt: string | null;
  }>>(await sharedApiFetch("/api/wiki/audit/space-deletions"));
  return rows.map((r) => ({
    ...r, id: String(r.id), targetId: r.targetId === null ? null : String(r.targetId), actorId: String(r.actorId),
  }));
}

/** 스페이스 감사 로그(W23) — 스페이스 ADMIN만. 아니면 403이 그대로 올라온다. */
export async function listAudit(spaceId: string): Promise<AuditEntry[]> {
  const rows = await json<Array<{
    id: number | string;
    action: string;
    targetType: string;
    targetId: number | string | null;
    targetLabel: string;
    detail: string | null;
    actorId: number | string;
    createdAt: string | null;
  }>>(await sharedApiFetch(`/api/wiki/spaces/${toBackendId(spaceId)}/audit`));
  return rows.map((r) => ({
    ...r,
    id: String(r.id),
    targetId: r.targetId === null ? null : String(r.targetId),
    actorId: String(r.actorId),
  }));
}

interface AuditRowDto {
  id: number | string;
  action: string;
  targetType: string;
  targetId: number | string | null;
  targetLabel: string;
  detail: string | null;
  actorId: number | string;
  createdAt: string | null;
}

interface AuditFeedItemDto {
  id: number | string;
  eventType: string;
  actorId: number | string | null;
  pageId: number | string | null;
  targetTitle: string | null;
  /** "조작 라벨" 또는 "조작 라벨 — 상세" */
  summary: string | null;
  occurredAt: string | null;
}

function mapAuditRow(r: AuditRowDto): AuditEntry {
  return {
    ...r,
    id: String(r.id),
    targetId: r.targetId === null ? null : String(r.targetId),
    actorId: String(r.actorId),
  };
}

/** 피드 행 → 옛 감사 행 모양. 상세는 summary의 " — " 뒤다(서버 AuditFeedItem.from과 같은 조립). */
function mapAuditFeedItem(r: AuditFeedItemDto): AuditEntry {
  const summary = r.summary ?? "";
  const separator = summary.indexOf(" — ");
  return {
    id: String(r.id),
    action: r.eventType,
    targetType: r.pageId === null ? "" : "PAGE",
    targetId: r.pageId === null ? null : String(r.pageId),
    targetLabel: r.targetTitle ?? "",
    detail: separator < 0 ? null : summary.slice(separator + 3),
    actorId: r.actorId === null ? "" : String(r.actorId),
    createdAt: r.occurredAt,
  };
}

/**
 * 스페이스 감사 쪽 목록(WIKI-4) — `GET /spaces/{id}/audit/feed?page&size&type&since` → `{items,page,size,total}`.
 * 이 경로가 없는 옛 서버(404)면 최신 100건 경로로 폴백하고 `X-Truncated`로 잘림을 알린다(`legacy: true`).
 */
export async function listAuditFeed(spaceId: string, query: AuditFeedQuery = {}): Promise<AuditFeedResult> {
  const params = new URLSearchParams();
  params.set("page", String(query.page ?? 0));
  if (query.size !== undefined) params.set("size", String(query.size));
  if (query.type) params.set("type", query.type);
  if (query.since) params.set("since", query.since);
  const res = await sharedApiFetch(`/api/wiki/spaces/${toBackendId(spaceId)}/audit/feed?${params.toString()}`);
  if (res.status === 404) {
    const legacy = await jsonSlice<AuditRowDto>(
      await sharedApiFetch(`/api/wiki/spaces/${toBackendId(spaceId)}/audit`));
    const entries = legacy.items.map(mapAuditRow);
    return { entries, page: 0, size: entries.length, total: entries.length, truncated: legacy.truncated, legacy: true };
  }
  const body = await json<{ items: AuditFeedItemDto[]; page: number; size: number; total: number }>(res);
  return {
    entries: (body.items ?? []).map(mapAuditFeedItem),
    page: body.page ?? 0,
    size: body.size ?? 0,
    total: body.total ?? 0,
    truncated: false,
    legacy: false,
  };
}

/**
 * 스페이스 권한 변경 이력(org-service).
 *
 * 위키 감사와 **같은 모양**으로 온다 — 화면이 두 기록을 한 목록으로 합치기 때문이다.
 * 권한이 없으면 403이 그대로 올라온다(위키 감사와 같은 취급).
 */
export async function listGrantAudit(spaceId: string): Promise<AuditEntry[]> {
  return json<AuditEntry[]>(await sharedApiFetch(
    `/api/org/grants/audit?resourceType=SPACE&resourceId=${encodeURIComponent(spaceId)}`));
}

/**
 * 색인 현황. **전역 관리자 여부를 확인하는 창구이기도 하다** — 아니면 403이 오고, 화면은
 * 관리 메뉴 자체를 감춘다. 그래서 403을 오류가 아니라 "권한 없음"으로 구분해 돌려준다.
 */
export async function getSearchIndexStatus(): Promise<SearchIndexStatus | null> {
  const res = await sharedApiFetch("/api/search/admin/reindex/status");
  if (res.status === 403) return null;
  return json<SearchIndexStatus>(res);
}

export async function startReindex(): Promise<ReindexJob> {
  return json<ReindexJob>(
    await sharedApiFetch("/api/search/admin/reindex", { method: "POST" }));
}

export async function getReindexJob(jobId: string): Promise<ReindexJob> {
  return json<ReindexJob>(
    await sharedApiFetch(`/api/search/admin/reindex/${encodeURIComponent(jobId)}`));
}
