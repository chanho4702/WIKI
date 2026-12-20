// 휴지통·보관(백엔드 어댑터).
import { sharedApiFetch } from "../apiClient";
import { type PageDto, mapPage, toBackendId, toClientId } from "../mapping";
import type { ListSlice, Page, PageRestoreResult, SliceQuery, TrashItem } from "../types";
import { collectAll, json, jsonSlice, withSlice } from "./http";

/* ── 보관(W23) — 목록 행은 휴지통과 같은 모양(TrashItem)이라 매핑을 공유한다 ── */
interface TrashRowDto {
  id: number; title: string; type: string; icon: string | null;
  deletedAt: string; deletedBy: number; descendantCount: number;
}

/** 휴지통·보관 쪽 크기 상한(백엔드 TrashController·ArchiveController — 루트 수 기준). */
const TRASH_MAX_LIMIT = 200;

async function trashSlice(path: string): Promise<ListSlice<TrashItem>> {
  const slice = await jsonSlice<TrashRowDto>(await sharedApiFetch(path));
  return { ...slice, items: mapTrashRows(slice.items) };
}

function mapTrashRows(rows: TrashRowDto[]): TrashItem[] {
  return rows.map((r) => ({
    id: toClientId(r.id),
    title: r.title,
    type: r.type === "folder" ? "folder" : "page",
    icon: r.icon,
    deletedAt: r.deletedAt,
    deletedBy: toClientId(r.deletedBy),
    descendantCount: r.descendantCount,
  }));
}

export async function listArchive(spaceId: string): Promise<TrashItem[]> {
  const path = `/api/wiki/spaces/${toBackendId(spaceId)}/archive`;
  return collectAll((cursor) => trashSlice(withSlice(path, cursor ? { cursor, limit: TRASH_MAX_LIMIT } : undefined)));
}

/** 보관 목록 한 쪽(WIKI-4) — 보관함 화면의 "더 보기". */
export async function listArchiveSlice(spaceId: string, query: SliceQuery): Promise<ListSlice<TrashItem>> {
  return trashSlice(withSlice(`/api/wiki/spaces/${toBackendId(spaceId)}/archive`, query));
}

export async function archivePage(id: string): Promise<Page> {
  return mapPage(await json(await sharedApiFetch(`/api/wiki/pages/${toBackendId(id)}/archive`, { method: "POST" })));
}

export async function unarchivePage(id: string): Promise<Page> {
  return mapPage(await json(await sharedApiFetch(`/api/wiki/pages/${toBackendId(id)}/unarchive`, { method: "POST" })));
}

export async function listTrash(spaceId: string): Promise<TrashItem[]> {
  const path = `/api/wiki/spaces/${toBackendId(spaceId)}/trash`;
  return collectAll((cursor) => trashSlice(withSlice(path, cursor ? { cursor, limit: TRASH_MAX_LIMIT } : undefined)));
}

/** 휴지통 한 쪽(WIKI-4) — 휴지통 화면의 "더 보기". */
export async function listTrashSlice(spaceId: string, query: SliceQuery): Promise<ListSlice<TrashItem>> {
  return trashSlice(withSlice(`/api/wiki/spaces/${toBackendId(spaceId)}/trash`, query));
}

export async function restorePage(id: string): Promise<PageRestoreResult> {
  const body = await json<{
    page: PageDto; reparentedToRoot: boolean; restoredCount: number;
  }>(await sharedApiFetch(`/api/wiki/pages/${toBackendId(id)}/restore`, { method: "POST" }));
  return {
    page: mapPage(body.page),
    reparentedToRoot: body.reparentedToRoot,
    restoredCount: body.restoredCount,
  };
}

export async function purgePage(id: string): Promise<void> {
  await json(await sharedApiFetch(`/api/wiki/pages/${toBackendId(id)}/purge`, { method: "DELETE" }));
}

export async function emptyTrash(spaceId: string): Promise<number> {
  const body = await json<{ purged: number }>(
    await sharedApiFetch(`/api/wiki/spaces/${toBackendId(spaceId)}/trash`, { method: "DELETE" }));
  return body.purged;
}
