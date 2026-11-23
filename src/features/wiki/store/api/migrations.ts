// 이관(M1 컨플루언스 DC → WIKI-2 2TB+)(백엔드 어댑터). 계약: 30_backend_contract.md §E-1.
import { sharedApiFetch } from "../apiClient";
import {
  type MigrationArchiveListDto,
  type MigrationBlobDto,
  type MigrationDeleteCandidateDto,
  type MigrationIssuesDto,
  type MigrationItemDto,
  type MigrationJobDto,
  type MigrationJobStatusDto,
  type MigrationJobSummaryDto,
  type MigrationPreflightDto,
  type MigrationReconciliationDto,
  type MigrationReportDto,
  type MigrationRunDto,
  extractError,
  mapMigrationArchives,
  mapMigrationBlob,
  mapMigrationDeleteCandidate,
  mapMigrationIssues,
  mapMigrationItem,
  mapMigrationJob,
  mapMigrationJobSummary,
  mapMigrationPreflight,
  mapMigrationReconciliation,
  mapMigrationReport,
  mapMigrationRun,
  mapMigrationStatus,
  migrationCursor,
  toBackendId,
} from "../mapping";
import type {
  MigrationArchiveListing,
  MigrationBlobFilter,
  MigrationBlobPage,
  MigrationCreateInput,
  MigrationCsvFile,
  MigrationDeleteApproveResult,
  MigrationDeleteCandidatePage,
  MigrationDiscoverStart,
  MigrationIssueFilter,
  MigrationIssuesPage,
  MigrationItemFilter,
  MigrationBlobRetryResult,
  MigrationBlobRetrySelection,
  MigrationItemActionResult,
  MigrationItemPage,
  MigrationItemSelection,
  MigrationJob,
  MigrationJobStatusView,
  MigrationJobSummary,
  MigrationLinkFixupResult,
  MigrationLocationInput,
  MigrationPreflightInput,
  MigrationPreflightResult,
  MigrationReconciliation,
  MigrationReport,
  MigrationRun,
  MigrationRunType,
  MigrationSourceInput,
  MigrationSourceProbe,
} from "../types";
import { json } from "./http";

const base = (id: string) => `/api/migration/${toBackendId(id)}`;

function postJson(path: string, body?: unknown): Promise<Response> {
  return sharedApiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") q.set(key, String(value));
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}

function sourceBody(source: MigrationSourceInput) {
  return { baseUrl: source.baseUrl.trim(), spaceKey: source.spaceKey.trim(), token: source.token };
}

function locationBody(location: MigrationLocationInput) {
  return {
    kind: location.kind,
    path: location.kind === "MOUNT" ? (location.path ?? "").trim() : null,
    uri: location.kind === "S3" ? (location.uri ?? "").trim() : null,
    credentials: location.credentials ?? null,
    ...(location.parts && location.parts.length > 0 ? { parts: location.parts } : {}),
  };
}

/** 연결 확인(M-01) — 잡을 만들기 전에 주소·키·토큰이 맞는지만 본다. */
export async function probeConfluenceDc(input: MigrationSourceInput): Promise<MigrationSourceProbe> {
  const dto = await json<{ spaceName: string; homepageId?: string | number | null; pageCount?: number | null }>(
    await postJson("/api/migration/confluence-dc/probe", sourceBody(input)),
  );
  return {
    spaceName: dto.spaceName,
    // DC content id는 숫자로도 문자열로도 온다 — 화면은 표시만 하므로 문자열로 고정한다.
    homepageId: dto.homepageId === null || dto.homepageId === undefined ? null : String(dto.homepageId),
    // 서버가 총 개수를 못 세면 null이다. 0건과 구분해야 한다.
    pageCount: dto.pageCount ?? null,
  };
}

/**
 * 원본 점검(WIKI-2). 차단 항목이 있어도 HTTP는 200 + `blocked:true`다 — 400은 요청 자체가 틀렸을 때다.
 * 비밀(토큰·S3 자격증명)은 이 본문으로만 나가고 응답에 다시 오지 않는다.
 */
export async function preflightMigrationSource(input: MigrationPreflightInput): Promise<MigrationPreflightResult> {
  return mapMigrationPreflight(
    await json<MigrationPreflightDto>(
      await postJson("/api/migration/sources/preflight", {
        provider: input.provider,
        ...(input.source ? { source: sourceBody(input.source) } : {}),
        ...(input.location ? { location: locationBody(input.location) } : {}),
        ...(input.notion ? { notion: input.notion } : {}),
        ...(input.expectedBytes !== undefined ? { expectedBytes: input.expectedBytes } : {}),
        ...(input.historyVersions !== undefined ? { historyVersions: input.historyVersions } : {}),
      }),
    ),
  );
}

/** 마운트 루트(`MIGRATION_SOURCE_DIR`) 아래 디렉터리·zip 목록. 루트 밖은 서버가 400. */
export async function listMigrationArchives(path = ""): Promise<MigrationArchiveListing> {
  return mapMigrationArchives(
    await json<MigrationArchiveListDto>(await sharedApiFetch(`/api/migration/sources/archives${query({ path })}`)),
  );
}

/** 관리자 잡 목록(최신순 50). 403이면 null — 전역 관리자가 아니다(색인 관리와 같은 판정). */
export async function listMigrationJobs(): Promise<MigrationJobSummary[] | null> {
  const res = await sharedApiFetch("/api/migration");
  if (res.status === 403) return null;
  return (await json<MigrationJobSummaryDto[]>(res)).map(mapMigrationJobSummary);
}

export async function createMigrationJob(input: MigrationCreateInput): Promise<MigrationJob> {
  return mapMigrationJob(
    await json<MigrationJobDto>(
      await postJson("/api/migration", {
        provider: input.provider,
        ...(input.targetSpaceId ? { targetSpaceId: toBackendId(input.targetSpaceId) } : {}),
        mode: input.mode,
        ...(input.sourceInstanceId ? { sourceInstanceId: input.sourceInstanceId.trim() } : {}),
        ...(input.source ? { source: sourceBody(input.source) } : {}),
        ...(input.location ? { location: locationBody(input.location) } : {}),
        ...(input.notion ? { notion: input.notion } : {}),
        ...(input.spaceMappings && input.spaceMappings.length > 0
          ? {
              spaceMappings: input.spaceMappings.map((m) => ({
                sourceSpaceKey: m.sourceSpaceKey,
                ...(m.targetSpaceId ? { targetSpaceId: toBackendId(m.targetSpaceId) } : {}),
                ...(m.createSpace ? { createSpace: m.createSpace } : {}),
              })),
            }
          : {}),
        ...(input.options ? { options: input.options } : {}),
      }),
    ),
  );
}

/**
 * 발견 시작. **비동기(202)** — 응답 수는 "지금까지"이고 진행은 `getMigrationStatus`의 discovery로 본다.
 * 도는 중에 다시 눌러도 새로 시작하지 않고, FAILED 뒤에는 마지막 체크포인트부터 잇는다(서버 규칙).
 */
export async function discoverMigrationJob(id: string): Promise<MigrationDiscoverStart> {
  const dto = await json<{ discovered?: number; enqueued?: number; skipped?: number; state?: MigrationDiscoverStart["state"] }>(
    await postJson(`${base(id)}/discover`),
  );
  return {
    discovered: dto.discovered ?? 0,
    enqueued: dto.enqueued ?? 0,
    skipped: dto.skipped ?? 0,
    // 구버전(동기) 서버는 state를 주지 않는다 — 그때는 이미 끝난 것이다.
    state: dto.state ?? "DONE",
  };
}

export async function startMigrationJob(id: string): Promise<MigrationJob> {
  return mapMigrationJob(await json<MigrationJobDto>(await postJson(`${base(id)}/start`)));
}

/** 실행 시작 — FULL은 `/start`와 같고, DELTA는 끝난 잡을 변경분만 다시 연다. 비밀을 파기한 잡의 델타는 409. */
export async function startMigrationRun(id: string, type: MigrationRunType): Promise<MigrationJob> {
  return mapMigrationJob(await json<MigrationJobDto>(await postJson(`${base(id)}/runs`, { type })));
}

/** RUNNING → PAUSED. 진행 중이던 항목은 끝까지 가고 새로 집지 않는다. */
export async function pauseMigrationJob(id: string): Promise<MigrationJob> {
  return mapMigrationJob(await json<MigrationJobDto>(await postJson(`${base(id)}/pause`)));
}

export async function resumeMigrationJob(id: string): Promise<MigrationJob> {
  return mapMigrationJob(await json<MigrationJobDto>(await postJson(`${base(id)}/resume`)));
}

export async function cancelMigrationJob(id: string): Promise<MigrationJob> {
  return mapMigrationJob(await json<MigrationJobDto>(await postJson(`${base(id)}/cancel`)));
}

export async function getMigrationJob(id: string): Promise<MigrationJob> {
  return mapMigrationJob(await json<MigrationJobDto>(await sharedApiFetch(base(id))));
}

/** 폴링 전용(5초) — 집계·최신 진행 스냅샷만 읽는 가벼운 응답. */
export async function getMigrationStatus(id: string): Promise<MigrationJobStatusView> {
  return mapMigrationStatus(await json<MigrationJobStatusDto>(await sharedApiFetch(`${base(id)}/status`)));
}

/**
 * 끝난 잡의 링크 정리만 다시 돌린다 — 문서를 다시 이관하지 않는다. 이미 정리된 문서에는 임시
 * 링크가 남아 있지 않아 손대지 않으므로 **다시 눌러도 안전하고**, 두 번째 실행의 touched가 0인
 * 것이 곧 "고칠 것이 없다"는 뜻이다. 끝나지 않은 잡이면 서버가 409를 준다.
 */
export async function rerunMigrationLinkFixup(id: string): Promise<MigrationLinkFixupResult> {
  const dto = await json<{ touched?: number; failed?: number }>(await postJson(`${base(id)}/link-fixup`));
  return { touched: dto.touched ?? 0, failed: dto.failed ?? 0 };
}

/** 호환 — 데드레터는 앞 500건까지만 온다. 새 화면은 `/status`·`/issues`·키셋 `/items`를 쓴다. */
export async function getMigrationReport(id: string): Promise<MigrationReport> {
  return mapMigrationReport(await json<MigrationReportDto>(await sharedApiFetch(`${base(id)}/report`)));
}

export async function listMigrationItems(id: string, filter: MigrationItemFilter = {}): Promise<MigrationItemPage> {
  const keyset = filter.after !== undefined;
  const dto = await json<{
    items?: MigrationItemDto[];
    page?: number;
    size?: number;
    total?: number;
    nextAfter?: number | string | null;
  }>(
    await sharedApiFetch(
      `${base(id)}/items${query({
        status: filter.status,
        stage: filter.stage,
        code: filter.code,
        after: filter.after,
        limit: filter.limit,
        page: keyset ? undefined : filter.page || undefined,
      })}`,
    ),
  );
  return {
    items: (dto.items ?? []).map(mapMigrationItem),
    page: dto.page ?? (keyset ? -1 : 0),
    size: dto.size ?? 50,
    total: dto.total ?? 0,
    nextAfter: migrationCursor(dto.nextAfter),
  };
}

/** 코드별 집계 + 표본 키셋. 표본은 (심각도, 코드)마다 상한까지만 저장된다 — 건수는 `total`. */
export async function listMigrationIssues(id: string, filter: MigrationIssueFilter = {}): Promise<MigrationIssuesPage> {
  return mapMigrationIssues(
    await json<MigrationIssuesDto>(
      await sharedApiFetch(`${base(id)}/issues${query({ code: filter.code, after: filter.after, limit: filter.limit })}`),
    ),
  );
}

/** 첨부 원장 키셋(W2부터 채워진다). 원본 위치(locator)는 싣지 않는다. */
export async function listMigrationBlobs(id: string, filter: MigrationBlobFilter = {}): Promise<MigrationBlobPage> {
  const dto = await json<{ items?: MigrationBlobDto[]; size?: number; total?: number; nextAfter?: number | string | null }>(
    await sharedApiFetch(
      `${base(id)}/blobs${query({ status: filter.status, after: filter.after ?? "0", limit: filter.limit })}`,
    ),
  );
  return {
    items: (dto.items ?? []).map(mapMigrationBlob),
    size: dto.size ?? 50,
    total: dto.total ?? 0,
    nextAfter: migrationCursor(dto.nextAfter),
  };
}

function selectionBody(selection: MigrationItemSelection) {
  if (selection.ids && selection.ids.length > 0) return { ids: selection.ids.map(toBackendId) };
  return { filter: selection.filter ?? {} };
}

/**
 * 데드레터 재시도(W5, BE1 b845160). 고른 행 또는 코드·상태 일괄. 재시도는 끝난 잡을 RUNNING으로 다시 연다.
 * 원본 비밀을 파기한 잡이면 409 문구가 그대로 올라온다 — 먼저 `updateMigrationCredentials`.
 */
export async function retryMigrationItems(id: string, selection: MigrationItemSelection): Promise<MigrationItemActionResult> {
  return actionResult(await json<ActionDto>(await postJson(`${base(id)}/items/retry`, selectionBody(selection))));
}

/** 건너뛰기(SKIPPED) — 사유 필수(W5). 남은 데드레터를 모두 건너뛰면 잡은 COMPLETED_WITH_WARNINGS가 된다. */
export async function skipMigrationItems(
  id: string,
  selection: MigrationItemSelection,
  reason: string,
): Promise<MigrationItemActionResult> {
  return actionResult(
    await json<ActionDto>(await postJson(`${base(id)}/items/skip`, { ...selectionBody(selection), reason })),
  );
}

type ActionDto = { affected?: number; jobStatus?: MigrationItemActionResult["jobStatus"] };
const actionResult = (dto: ActionDto): MigrationItemActionResult => ({
  affected: dto.affected ?? 0,
  jobStatus: dto.jobStatus ?? null,
});

/**
 * 첨부 재시도(BE1 8031360) — 끝난 문서에 매달린 DEAD_LETTER 첨부만. 끝난 잡은 RUNNING으로 다시 열린다.
 * 대상이 많으면 202(백그라운드)로 `accepted:true` + `estimated`만 온다. PENDING·CANCELLED·비밀 파기 잡은 409.
 */
export async function retryMigrationBlobs(id: string, selection: MigrationBlobRetrySelection): Promise<MigrationBlobRetryResult> {
  const dto = await json<{
    accepted?: boolean;
    estimated?: number;
    affectedBlobs?: number;
    affectedItems?: number;
    jobStatus?: MigrationBlobRetryResult["jobStatus"];
  }>(
    await postJson(`${base(id)}/blobs/retry`, {
      ...(selection.ids && selection.ids.length > 0 ? { ids: selection.ids.map(toBackendId) } : {}),
      ...(selection.all ? { all: true } : {}),
      ...(selection.errorCode ? { errorCode: selection.errorCode } : {}),
    }),
  );
  return {
    accepted: dto.accepted === true,
    estimated: dto.estimated ?? 0,
    affectedBlobs: dto.affectedBlobs ?? 0,
    affectedItems: dto.affectedItems ?? 0,
    jobStatus: dto.jobStatus ?? null,
  };
}

/** 파기한 원본 비밀을 다시 넣는다(204). 비밀은 본문으로만 — 응답·저장에 다시 나오지 않는다. */
export async function updateMigrationCredentials(id: string, secret: string): Promise<void> {
  const res = await sharedApiFetch(`${base(id)}/source/credentials`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret }),
  });
  if (!res.ok) await json(res);
}

/**
 * 3열 대조(원본 / 원장 / 위키 실측) — W5. 서버가 비동기로 계산한다: 처음 부르면 RUNNING(rows가 비었을 수 있다),
 * 다시 부르면 READY. refresh면 처음부터 다시 계산한다. 끝나지 않은 잡은 409.
 */
export async function getMigrationReconciliation(id: string, options: { refresh?: boolean } = {}): Promise<MigrationReconciliation> {
  return mapMigrationReconciliation(
    await json<MigrationReconciliationDto>(
      await sharedApiFetch(`${base(id)}/reconciliation${options.refresh ? "?refresh=true" : ""}`),
    ),
  );
}

/** 대조 CSV(READY일 때만, 아니면 409). 파일 저장은 화면 몫 — 스토어는 내용과 파일 이름만 돌려준다. */
export async function downloadMigrationReconciliationCsv(id: string): Promise<MigrationCsvFile> {
  const res = await sharedApiFetch(`${base(id)}/reconciliation.csv`);
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw new Error(extractError(res.status, body));
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  return {
    filename: match ? decodeURIComponent(match[1]) : `migration-${id}-reconciliation.csv`,
    content: await res.text(),
  };
}

/** 실행 이력(FULL·DELTA) — W6(BE1 bfe8dc9). 404(아직 없는 서버)면 빈 목록이 아니라 null. */
export async function listMigrationRuns(id: string): Promise<MigrationRun[] | null> {
  const res = await sharedApiFetch(`${base(id)}/runs`);
  if (res.status === 404 || res.status === 405) return null;
  return (await json<MigrationRunDto[]>(res)).map(mapMigrationRun);
}

/** 원본 삭제 후보(D-07) 키셋 — W6. */
export async function listMigrationDeleteCandidates(
  id: string,
  filter: { after?: string; limit?: number } = {},
): Promise<MigrationDeleteCandidatePage> {
  const dto = await json<{
    items?: MigrationDeleteCandidateDto[];
    total?: number;
    nextAfter?: number | string | null;
    guardExceeded?: boolean;
    guardThreshold?: number;
  }>(await sharedApiFetch(`${base(id)}/delete-candidates${query({ after: filter.after ?? "0", limit: filter.limit })}`));
  return {
    items: (dto.items ?? []).map(mapMigrationDeleteCandidate),
    total: dto.total ?? 0,
    nextAfter: migrationCursor(dto.nextAfter),
    guardExceeded: dto.guardExceeded === true,
    guardThreshold: dto.guardThreshold ?? 1000,
  };
}

/**
 * 삭제 후보 승인 → 위키 휴지통(복구 가능, 영구 삭제 없음). 대량 삭제 가드를 넘으면 `confirmLargeDelete`가
 * 있어야 한다(서버 409). 삭제 전파가 TRASH가 아닌 잡도 409. W6.
 */
export async function approveMigrationDeletes(
  id: string,
  input: { ids?: string[]; all?: boolean; confirmLargeDelete?: boolean },
): Promise<MigrationDeleteApproveResult> {
  const dto = await json<{ approved?: number; trashed?: number; rejected?: number }>(
    await postJson(`${base(id)}/delete-candidates/approve`, {
      ...(input.ids ? { ids: input.ids.map(toBackendId) } : {}),
      ...(input.all ? { all: true } : {}),
      ...(input.confirmLargeDelete ? { confirmLargeDelete: true } : {}),
    }),
  );
  return { approved: dto.approved ?? 0, trashed: dto.trashed ?? dto.approved ?? 0, rejected: dto.rejected ?? 0 };
}
