// 이관 목업 — 폴링 횟수로 진행하는 고정 시나리오(M1 → WIKI-2 2TB+).
//
// 수백만 항목을 저장하지 않는다. 잡마다 시나리오(규모·오류 분포) + 진행 틱만 저장하고, 항목·첨부·이슈 표본·
// 집계는 순번(1..n)에서 결정적으로 파생한다 — 그래야 300만 항목 잡에서도 키셋 쪽 조회가 쪽 크기만큼만 일한다.
// 서버 규칙(0인 집계 키 없음, 진행은 `/status` 폴링만 당김, 비밀 미저장)을 그대로 흉내낸다.
import type {
  MigrationArchiveEntry,
  MigrationArchiveListing,
  MigrationBlob,
  MigrationBlobFilter,
  MigrationBlobPage,
  MigrationCreateInput,
  MigrationCsvFile,
  MigrationDeadLetter,
  MigrationDeleteCandidate,
  MigrationDeleteApproveResult,
  MigrationDeleteCandidatePage,
  MigrationDiscoverStart,
  MigrationIssueCount,
  MigrationIssueFilter,
  MigrationIssueSample,
  MigrationIssueSeverity,
  MigrationIssuesPage,
  MigrationItem,
  MigrationBlobRetryResult,
  MigrationBlobRetrySelection,
  MigrationItemActionResult,
  MigrationItemFilter,
  MigrationItemPage,
  MigrationItemSelection,
  MigrationItemStatus,
  MigrationJob,
  MigrationJobIssue,
  MigrationJobRecord,
  MigrationJobStatus,
  MigrationJobStatusView,
  MigrationJobSummary,
  MigrationLinkFixupResult,
  MigrationPreflightCheck,
  MigrationPreflightInput,
  MigrationPreflightResult,
  MigrationProvider,
  MigrationReconciliation,
  MigrationReport,
  MigrationRun,
  MigrationRunType,
  MigrationScaleState,
  MigrationScenario,
  MigrationSourceInput,
  MigrationSourceProbe,
  Space,
  WikiData,
} from "../types";
import { clone, load, nextId, persist } from "./db";

// ── 시나리오 ──────────────────────────────────────────────────

interface IssueDef {
  severity: MigrationIssueSeverity;
  code: string;
  /** 순번 o가 `o % every === offset % every`이고 o ≤ offset이 아닐 때 생긴다. */
  every: number;
  offset: number;
  path: (o: number) => string;
}

interface Scenario {
  pages: number;
  blobs: number;
  bytes: number;
  /** 폴링 한 번에 처리되는 페이지 수. */
  perTick: number;
  /** 발견이 끝나는 데 걸리는 폴링 수. */
  discoveryTicks: number;
  /** 순번이 이 수의 배수면 데드레터. */
  deadEvery: number;
  deadCodes: string[];
  issues: IssueDef[];
  /** 진행 중 RUNNING·DEFERRED 창 크기(SMALL은 0 — 화면 숫자가 틱마다 딱 떨어지게). */
  runningWindow: number;
  deferredWindow: number;
  /** 이 틱에서 원본이 속도를 제한한다(DC·노션 API). 그 틱에는 나아가지 않는다. */
  throttleTick: number | null;
  /** 이 틱에서 스테이징이 차 바이트 claim이 멈춘다(아카이브). */
  capacityTick: number | null;
  sourceRef: (record: MigrationJobRecord) => string | null;
  /** 마지막 델타가 찾는 삭제 후보 수. */
  deleteCandidates: number;
  /** 첨부 순번이 이 수의 배수면 첨부 데드레터(문서는 끝난다 — 잡은 경고 완료). 0이면 없음. */
  blobDeadEvery: number;
  /**
   * 보여 줄 처리율 — 기획 §A-3 목표치. 목업은 폴링 몇 번에 끝나지만 처리율·ETA는 실제 규모로 보인다
   * (300만 항목이 1분에 끝나는 것처럼 보이면 화면 검토가 무의미하다).
   */
  itemsPerSecond: number;
  bytesPerSecond: number;
}

const SAMPLE_LIMIT = 1000;
/** 첨부 데드레터의 사유 코드(BE1 신규). */
const BLOB_DEAD_CODE = "ATTACHMENT_UNEXPECTED_FAILURE";

const SCENARIOS: Record<MigrationScenario, Scenario> = {
  // M1부터 내려온 고정 시나리오 — 발견 12건, 폴링마다 3건, 경고 2종, 데드레터 1건(12번째).
  SMALL: {
    pages: 12,
    blobs: 6,
    bytes: 31_457_280,
    perTick: 3,
    discoveryTicks: 1,
    deadEvery: 12,
    deadCodes: ["DC_NOT_FOUND"],
    issues: [
      { severity: "WARNING", code: "MACRO_OPAQUE", every: 12, offset: 3, path: () => "macro:jira" },
      { severity: "WARNING", code: "ATTACHMENT_NOT_COPIED", every: 12, offset: 7, path: () => "attachment:설계도.png" },
    ],
    runningWindow: 0,
    deferredWindow: 0,
    throttleTick: 2,
    capacityTick: null,
    sourceRef: (r) => (r.source ? `dc:${r.source.baseUrl}` : null),
    deleteCandidates: 2,
    blobDeadEvery: 0,
    itemsPerSecond: 1.2,
    bytesPerSecond: 6_291_456,
  },
  // 컨플 사이트 백업 2TB급 — 기획 §A 설계 기준(페이지 300만·첨부 2,000만·1.95TB).
  SITE: {
    pages: 3_000_000,
    blobs: 20_000_000,
    bytes: 1_950_000_000_000,
    perTick: 250_000,
    discoveryTicks: 2,
    deadEvery: 997,
    deadCodes: ["ARCHIVE_ENTRY_MISSING", "ATTACHMENT_TOO_LARGE"],
    issues: [
      { severity: "WARNING", code: "AUTHOR_UNMAPPED", every: 12, offset: 5, path: (o) => `page:${100000 + o}` },
      { severity: "WARNING", code: "MACRO_OPAQUE", every: 40, offset: 11, path: (o) => `macro:jira@page:${100000 + o}` },
      { severity: "INFO", code: "ARCHIVE_NAME_ENCODING", every: 5000, offset: 77, path: (o) => `attachments/${o}/파일명.pdf` },
    ],
    runningWindow: 32,
    deferredWindow: 500,
    throttleTick: null,
    capacityTick: 3,
    sourceRef: () => null,
    deleteCandidates: 4_200,
    blobDeadEvery: 400_000,
    itemsPerSecond: 150,
    bytesPerSecond: 104_857_600,
  },
  NOTION_EXPORT: {
    pages: 50_000,
    blobs: 120_000,
    bytes: 86_000_000_000,
    perTick: 10_000,
    discoveryTicks: 1,
    deadEvery: 4999,
    deadCodes: ["NOTION_HTML_UNPARSED"],
    issues: [
      { severity: "WARNING", code: "NOTION_DB_FLATTENED", every: 25, offset: 4, path: (o) => `notion:db-${o}` },
    ],
    runningWindow: 32,
    deferredWindow: 100,
    throttleTick: null,
    capacityTick: null,
    sourceRef: () => null,
    deleteCandidates: 120,
    blobDeadEvery: 0,
    itemsPerSecond: 60,
    bytesPerSecond: 41_943_040,
  },
  NOTION_API: {
    pages: 2_000,
    blobs: 3_000,
    bytes: 4_200_000_000,
    perTick: 500,
    discoveryTicks: 1,
    deadEvery: 1000,
    deadCodes: ["NOTION_FILE_EXPIRED"],
    issues: [
      { severity: "WARNING", code: "NOTION_SYNCED_BLOCK_COPIED", every: 50, offset: 9, path: (o) => `notion:block-${o}` },
    ],
    runningWindow: 16,
    deferredWindow: 40,
    throttleTick: 2,
    capacityTick: null,
    sourceRef: (r) => `notion:${r.sourceInstanceId ?? "workspace"}`,
    deleteCandidates: 3,
    blobDeadEvery: 0,
    itemsPerSecond: 2.5,
    bytesPerSecond: 2_097_152,
  },
};

function scenarioFor(provider: MigrationProvider): MigrationScenario {
  switch (provider) {
    case "CONFLUENCE_ARCHIVE":
      return "SITE";
    case "NOTION_EXPORT":
      return "NOTION_EXPORT";
    case "NOTION":
      return "NOTION_API";
    default:
      return "SMALL";
  }
}

/**
 * 링크 정리가 문서 하나를 못 고친 상태 — 항목 표에도 이슈 집계에도 나오지 않는 손실이라 상세 화면의
 * "잡 이슈"에서만 보인다. 링크 정리를 다시 돌리면 사라진다.
 */
const MOCK_LINK_FIXUP_ISSUE = (): MigrationJobIssue => ({
  severity: "ERROR",
  code: "LINK_FIXUP_FAILED",
  sourcePath: "page:1042",
  occurrences: 1,
});

// ── 저장 ──────────────────────────────────────────────────────

function migrationsOf(data: WikiData): MigrationJobRecord[] {
  return (data.migrations ??= []);
}

function freshScale(scenario: MigrationScenario): MigrationScaleState {
  return {
    scenario,
    discoveryState: "IDLE",
    discoveryTicks: 0,
    pagesDone: 0,
    ticks: 0,
    deltaTicks: 0,
    throttleUntil: null,
    overrides: {},
    bulk: [],
    runs: [],
    deleteCandidates: 0,
    deleteState: {},
    deleteAllState: null,
    reconRequests: 0,
    credentialsForgotten: false,
    hadSecret: false,
    options: {},
    location: null,
  };
}

/** 예전(M1) 저장분 보정 — 항목 배열이 있던 잡은 SMALL 시나리오의 진행 틱으로 옮긴다. */
function scaleOf(record: MigrationJobRecord): MigrationScaleState {
  if (!record.scale) {
    const scale = freshScale("SMALL");
    if (record.items.length > 0) scale.discoveryState = "DONE";
    scale.pagesDone = record.items.filter((i) => i.status === "COMPLETED" || i.status === "DEAD_LETTER").length;
    record.scale = scale;
    record.items = [];
  }
  return record.scale;
}

function findMigration(data: WikiData, id: string): MigrationJobRecord {
  const found = migrationsOf(data).find((j) => j.id === id);
  if (!found) throw new Error("마이그레이션 잡을 찾을 수 없습니다");
  return found;
}

function scenarioOf(record: MigrationJobRecord): Scenario {
  return SCENARIOS[scaleOf(record).scenario];
}

// ── 순번 → 상태 파생 ──────────────────────────────────────────

const FINISHED: MigrationJobStatus[] = ["COMPLETED", "COMPLETED_WITH_WARNINGS", "FAILED"];
const isFinished = (status: MigrationJobStatus) => FINISHED.includes(status);
const isActive = (status: MigrationJobStatus) => status === "RUNNING" || status === "PAUSED";

function discovered(record: MigrationJobRecord): number {
  const scale = scaleOf(record);
  const sc = scenarioOf(record);
  if (scale.discoveryState === "DONE") return sc.pages;
  if (scale.discoveryState === "IDLE") return 0;
  return Math.min(sc.pages, Math.floor((sc.pages * scale.discoveryTicks) / sc.discoveryTicks));
}

function deadCodeOf(sc: Scenario, o: number): string {
  const g = o / sc.deadEvery;
  return sc.deadCodes[(g - 1) % sc.deadCodes.length];
}

function isDead(sc: Scenario, o: number): boolean {
  return o % sc.deadEvery === 0;
}

/** 데드레터 순번의 현재 상태 — 개별 조작 > 코드 일괄 > 데드레터. */
function deadStatus(record: MigrationJobRecord, o: number): MigrationItemStatus {
  const scale = scaleOf(record);
  const own = scale.overrides[String(o)];
  if (own) return own;
  const code = deadCodeOf(scenarioOf(record), o);
  for (let i = scale.bulk.length - 1; i >= 0; i -= 1) {
    const b = scale.bulk[i];
    if (b.code === code && o <= b.upTo) return b.status;
  }
  return "DEAD_LETTER";
}

function windows(record: MigrationJobRecord) {
  const sc = scenarioOf(record);
  const done = scaleOf(record).pagesDone;
  const active = record.status === "RUNNING" && scaleOf(record).runs.at(-1)?.type !== "DELTA";
  const total = discovered(record);
  const runEnd = active ? Math.min(total, done + sc.runningWindow) : done;
  const deferEnd = active ? Math.min(total, runEnd + sc.deferredWindow) : runEnd;
  return { done, runEnd, deferEnd, total };
}

function statusAt(record: MigrationJobRecord, o: number): MigrationItemStatus {
  const sc = scenarioOf(record);
  const w = windows(record);
  if (o <= w.done) return isDead(sc, o) ? deadStatus(record, o) : "COMPLETED";
  if (o <= w.runEnd) return "RUNNING";
  if (o <= w.deferEnd) return "DEFERRED";
  return "PENDING";
}

function stageOf(status: MigrationItemStatus): MigrationItem["stage"] {
  switch (status) {
    case "COMPLETED":
      return "DONE";
    case "RUNNING":
      return "WRITE";
    case "DEFERRED":
      return "RESOLVE";
    default:
      return "EXTRACT";
  }
}

function itemAt(record: MigrationJobRecord, o: number): MigrationItem {
  const sc = scenarioOf(record);
  const status = statusAt(record, o);
  const dead = isDead(sc, o) && o <= scaleOf(record).pagesDone;
  return {
    id: `${record.id}-${o}`,
    jobId: record.id,
    externalObjectId: String(100000 + o),
    sourceVersion: "1",
    stage: stageOf(status),
    status,
    retryCount: dead && status !== "COMPLETED" ? 8 : 0,
    nextAttemptAt: status === "DEFERRED" ? new Date(Date.now() + 30_000).toISOString() : null,
    // 시험 실행은 페이지를 만들지 않는다 — 보고서만 남는다(설계 §1.4 RESOLVE).
    targetPageId: status === "COMPLETED" && record.mode === "IMPORT" ? `mig-${record.id}-${o}` : null,
    lastErrorCode: dead && status !== "COMPLETED" ? deadCodeOf(sc, o) : status === "DEFERRED" ? "PARENT_PENDING" : null,
  };
}

/** 처리 범위 안의 데드레터 순번들(최대 수천 개 — 300만/997). */
function deadOrdinals(record: MigrationJobRecord, upTo = scaleOf(record).pagesDone): number[] {
  const sc = scenarioOf(record);
  const out: number[] = [];
  for (let o = sc.deadEvery; o <= upTo; o += sc.deadEvery) out.push(o);
  return out;
}

function pageCounts(record: MigrationJobRecord) {
  const w = windows(record);
  const byStatus: Record<string, number> = {};
  const add = (key: string, n: number) => {
    if (n > 0) byStatus[key] = (byStatus[key] ?? 0) + n;
  };
  let completed = w.done;
  for (const o of deadOrdinals(record)) {
    const s = deadStatus(record, o);
    if (s !== "COMPLETED") {
      completed -= 1;
      add(s, 1);
    }
  }
  add("COMPLETED", completed);
  add("RUNNING", w.runEnd - w.done);
  add("DEFERRED", w.deferEnd - w.runEnd);
  add("PENDING", w.total - w.deferEnd);
  const byStage: Record<string, number> = {};
  for (const [status, n] of Object.entries(byStatus)) {
    const stage = stageOf(status as MigrationItemStatus);
    byStage[stage] = (byStage[stage] ?? 0) + n;
  }
  return { byStatus, byStage };
}

function blobsDone(record: MigrationJobRecord): number {
  const sc = scenarioOf(record);
  return Math.floor((sc.blobs * scaleOf(record).pagesDone) / sc.pages);
}

function isBlobDead(sc: Scenario, b: number): boolean {
  return sc.blobDeadEvery > 0 && b % sc.blobDeadEvery === 0;
}

/** 처리 범위 안에서 데드레터가 났던 첨부 수 — 이력(이슈 집계)이라 재시도해도 줄지 않는다. */
function deadBlobCount(record: MigrationJobRecord): number {
  const sc = scenarioOf(record);
  return sc.blobDeadEvery > 0 ? Math.floor(blobsDone(record) / sc.blobDeadEvery) : 0;
}

function deadBlobOrdinals(record: MigrationJobRecord): number[] {
  const sc = scenarioOf(record);
  return Array.from({ length: deadBlobCount(record) }, (_, i) => (i + 1) * sc.blobDeadEvery);
}

/** 데드레터가 났던 첨부의 지금 상태 — 개별 재시도 > 전체 재시도 > 데드레터. */
function deadBlobStatus(record: MigrationJobRecord, b: number): MigrationItemStatus {
  const scale = scaleOf(record);
  const own = scale.blobOverrides?.[String(b)];
  if (own) return own;
  if (scale.blobBulk && b <= scale.blobBulk.upTo) return scale.blobBulk.status;
  return "DEAD_LETTER";
}

function blobStatusBreakdown(record: MigrationJobRecord): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of deadBlobOrdinals(record)) {
    const s = deadBlobStatus(record, b);
    out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}

function blobStatusAt(record: MigrationJobRecord, b: number): MigrationItemStatus {
  const done = blobsDone(record);
  if (b <= done) return isBlobDead(scenarioOf(record), b) ? deadBlobStatus(record, b) : "COMPLETED";
  if (record.status === "RUNNING" && b <= done + 8) return "RUNNING";
  return "PENDING";
}

function issueCount(def: IssueDef, done: number): number {
  return done >= def.offset ? Math.floor((done - def.offset) / def.every) + 1 : 0;
}

function issueSummary(record: MigrationJobRecord): MigrationIssueCount[] {
  const sc = scenarioOf(record);
  const done = scaleOf(record).pagesDone;
  const rows: MigrationIssueCount[] = [];
  sc.deadCodes.forEach((code, ci) => {
    // 데드레터 오류는 이력이다 — 나중에 재시도로 풀려도 집계에서 지우지 않는다(서버 이슈 원장과 같다).
    const total = deadOrdinals(record).filter((o) => (o / sc.deadEvery - 1) % sc.deadCodes.length === ci).length;
    if (total > 0) {
      const kept = Math.min(total, SAMPLE_LIMIT);
      rows.push({ severity: "ERROR", code, rows: kept, occurrences: total, overflow: total - kept, total });
    }
  });
  const deadBlobs = deadBlobCount(record);
  if (deadBlobs > 0) {
    const kept = Math.min(deadBlobs, SAMPLE_LIMIT);
    rows.push({ severity: "WARNING", code: BLOB_DEAD_CODE, rows: kept, occurrences: deadBlobs, overflow: deadBlobs - kept, total: deadBlobs });
  }
  for (const def of sc.issues) {
    const total = issueCount(def, done);
    if (total === 0) continue;
    const kept = Math.min(total, SAMPLE_LIMIT);
    rows.push({ severity: def.severity, code: def.code, rows: kept, occurrences: total, overflow: total - kept, total });
  }
  const rank: Record<MigrationIssueSeverity, number> = { ERROR: 0, WARNING: 1, INFO: 2 };
  return rows.sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code));
}

function remainingDead(record: MigrationJobRecord): number {
  return deadOrdinals(record).filter((o) => deadStatus(record, o) === "DEAD_LETTER").length;
}

function hasPendingRetry(record: MigrationJobRecord): boolean {
  return deadOrdinals(record).some((o) => deadStatus(record, o) === "PENDING");
}

/**
 * 끝난 잡의 상태(BE1 마감 규칙) — 문서 데드레터가 남으면 FAILED, 건너뛴 문서나 첨부 데드레터가 있으면
 * COMPLETED_WITH_WARNINGS, 아니면 COMPLETED(변환 경고 이슈만으로는 완료다).
 */
function finalStatus(record: MigrationJobRecord): MigrationJobStatus {
  if (remainingDead(record) > 0) return "FAILED";
  const skipped = deadOrdinals(record).some((o) => deadStatus(record, o) === "SKIPPED");
  return skipped || (blobStatusBreakdown(record).DEAD_LETTER ?? 0) > 0 ? "COMPLETED_WITH_WARNINGS" : "COMPLETED";
}

function finishRun(record: MigrationJobRecord) {
  const now = new Date().toISOString();
  record.status = finalStatus(record);
  record.completedAt = now;
  const scale = scaleOf(record);
  const run = scale.runs.at(-1);
  if (run && !run.completedAt) {
    run.status = record.status;
    run.completedAt = now;
  }
  scale.reconRequests = 0;
  // 끝나면 원본 비밀을 파기한다(옵션 forgetCredentials) — 재시도·델타 전에 다시 넣어야 한다.
  if (scale.options.forgetCredentials && scale.hadSecret) scale.credentialsForgotten = true;
}

// ── 진행 ──────────────────────────────────────────────────────

/**
 * 폴링 한 번 분량. 진행은 시간이 아니라 **`getMigrationStatus` 호출 횟수**로 움직인다 — 잡 상세·항목·
 * 이슈 조회는 당기지 않는다(한 화면이 서로 다른 시점을 보면 안 된다). 취소·완료·일시정지 뒤에는 멈춘다.
 */
function advance(record: MigrationJobRecord): boolean {
  const scale = scaleOf(record);
  const sc = scenarioOf(record);
  let changed = false;

  if (scale.discoveryState === "RUNNING") {
    scale.discoveryTicks += 1;
    if (scale.discoveryTicks >= sc.discoveryTicks) {
      scale.discoveryState = "DONE";
      if (record.source) record.source.spaceName = "제품 문서";
    }
    if (record.source) record.source.discoveredCount = discovered(record);
    changed = true;
  }

  if (record.status !== "RUNNING") return changed;
  scale.ticks += 1;
  scale.throttleUntil = null;

  const run = scale.runs.at(-1);
  if (run?.type === "DELTA") {
    scale.deltaTicks += 1;
    if (scale.deltaTicks >= 2) {
      scale.deleteCandidates = sc.deleteCandidates;
      scale.deleteState = {};
      scale.deleteAllState = null;
      run.deletedCandidates = sc.deleteCandidates;
      finishRun(record);
    }
    return true;
  }

  if (sc.throttleTick !== null && scale.ticks === sc.throttleTick) {
    // 원본이 429 + Retry-After를 줬다 — 모든 노드가 함께 쉰다. 이번 틱은 나아가지 않는다.
    scale.throttleUntil = new Date(Date.now() + 45_000).toISOString();
    return true;
  }
  if (sc.capacityTick !== null && scale.ticks === sc.capacityTick) return true;

  // 재시도로 되돌린 항목은 다음 틱에 끝난다.
  for (const [key, status] of Object.entries(scale.overrides)) {
    if (status === "PENDING") scale.overrides[key] = "COMPLETED";
  }
  for (const b of scale.bulk) if (b.status === "PENDING") b.status = "COMPLETED";
  for (const [key, status] of Object.entries(scale.blobOverrides ?? {})) {
    if (status === "PENDING") scale.blobOverrides![key] = "COMPLETED";
  }
  if (scale.blobBulk?.status === "PENDING") scale.blobBulk.status = "COMPLETED";

  scale.pagesDone = Math.min(discovered(record), scale.pagesDone + sc.perTick);
  if (scale.pagesDone >= discovered(record) && !hasPendingRetry(record)) {
    finishRun(record);
    // 링크 정리는 잡이 끝난 뒤에 돈다. 실제 이관에서만 문서가 있으므로 시험 실행에는 남길 실패가 없다.
    if (record.mode === "IMPORT" && (record.jobIssues ?? []).length === 0 && scale.runs.length === 1) {
      record.jobIssues = [MOCK_LINK_FIXUP_ISSUE()];
    }
  }
  return true;
}

// ── 보기 ──────────────────────────────────────────────────────

function migrationJobView(record: MigrationJobRecord): MigrationJob {
  const scale = scaleOf(record);
  const counts = pageCounts(record);
  return clone({
    id: record.id,
    provider: record.provider,
    sourceInstanceId: record.sourceInstanceId,
    targetSpaceId: record.targetSpaceId,
    mode: record.mode,
    status: record.status,
    itemCount: discovered(record),
    startedAt: record.startedAt,
    completedAt: record.completedAt,
    createdAt: record.createdAt,
    source: record.source,
    counts,
    jobIssues: record.jobIssues ?? [],
    options: scale.options,
    location: scale.location,
    credentialsForgotten: scale.credentialsForgotten === true,
  });
}

function statusView(record: MigrationJobRecord): MigrationJobStatusView {
  const scale = scaleOf(record);
  const sc = scenarioOf(record);
  const counts = pageCounts(record);
  const total = discovered(record);
  const bDone = blobsDone(record);
  const bytesDone = Math.floor((sc.bytes * scale.pagesDone) / sc.pages);
  const throttled = scale.throttleUntil !== null && Date.parse(scale.throttleUntil) > Date.now();
  const capacity = record.status === "RUNNING" && sc.capacityTick !== null && scale.ticks === sc.capacityTick;
  const itemsRate = sc.itemsPerSecond;
  const bytesRate = sc.bytesPerSecond;
  const itemsLeft = total - scale.pagesDone + (sc.blobs - bDone);
  const bytesLeft = sc.bytes - bytesDone;
  const blobCounts: Record<string, number> = {};
  const addBlob = (k: string, n: number) => {
    if (n > 0) blobCounts[k] = (blobCounts[k] ?? 0) + n;
  };
  const blobsTotal = scale.discoveryState === "IDLE" ? 0 : Math.floor((sc.blobs * total) / sc.pages);
  const blobRunning = record.status === "RUNNING" ? Math.min(8, blobsTotal - bDone) : 0;
  const deadBreak = blobStatusBreakdown(record);
  const bDead = deadBlobCount(record) - (deadBreak.COMPLETED ?? 0);
  addBlob("COMPLETED", bDone - bDead);
  addBlob("DEAD_LETTER", deadBreak.DEAD_LETTER ?? 0);
  addBlob("PENDING", deadBreak.PENDING ?? 0);
  addBlob("RUNNING", blobRunning);
  addBlob("PENDING", blobsTotal - bDone - blobRunning);
  const blobStages: Record<string, number> = {};
  if (bDone - bDead > 0) blobStages.DONE = bDone - bDead;
  if (bDead > 0) blobStages.TRANSFER = bDead;
  if (blobsTotal - bDone > 0) blobStages.TRANSFER = (blobStages.TRANSFER ?? 0) + blobsTotal - bDone;
  const issues = issueSummary(record);
  const sum = (sev: MigrationIssueSeverity) => issues.filter((i) => i.severity === sev).reduce((a, i) => a + i.total, 0);
  const sourceRef = sc.sourceRef(record);
  const stagingLimit = 53_687_091_200;
  return clone({
    id: record.id,
    provider: record.provider,
    status: record.status,
    pausedReason:
      record.status === "PAUSED" ? "ADMIN" : throttled ? "RATE_LIMIT" : capacity ? "CAPACITY" : null,
    discovery: {
      state: scale.discoveryState,
      error: null,
      startedAt: record.createdAt,
      finishedAt: scale.discoveryState === "DONE" ? record.createdAt : null,
      discovered: total,
    },
    pages: { total, byStatus: counts.byStatus, byStage: counts.byStage, bytesTotal: 0, bytesDone: 0 },
    blobs: {
      total: blobsTotal,
      byStatus: blobCounts,
      byStage: blobStages,
      bytesTotal: scale.discoveryState === "IDLE" ? 0 : sc.bytes,
      bytesDone,
    },
    // 첫 스냅샷 전(시작 직후)에는 처리율을 모른다.
    progress:
      scale.ticks === 0
        ? null
        : {
            sampledAt: new Date().toISOString(),
            itemsDone: scale.pagesDone + bDone,
            itemsTotal: total + sc.blobs,
            bytesDone,
            bytesTotal: sc.bytes,
            itemsPerSecondShort: throttled || capacity ? 0 : itemsRate,
            itemsPerSecondLong: itemsRate,
            bytesPerSecondShort: throttled || capacity ? 0 : bytesRate,
            bytesPerSecondLong: bytesRate,
            etaSeconds: isActive(record.status) ? Math.round(Math.max(itemsLeft / itemsRate, bytesLeft / bytesRate)) : null,
          },
    throttle: sourceRef
      ? { sourceRef, pausedUntil: throttled ? scale.throttleUntil : null, rateFactor: throttled ? 0.5 : 1 }
      : null,
    staging: {
      usedBytes: capacity ? stagingLimit : 1_200_000_000,
      limitBytes: stagingLimit,
      freeBytes: 412_000_000_000,
      totalBytes: 500_000_000_000,
      acceptingBytes: !capacity,
    },
    issues: { errors: sum("ERROR"), warnings: sum("WARNING"), infos: sum("INFO") },
    startedAt: record.startedAt,
    completedAt: record.completedAt,
  });
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

// ── 원본 점검 ─────────────────────────────────────────────────

/** 연결 확인(M-01). 토큰은 **여기서 소비하고 버린다** — 어디에도 저장하지 않는다. */
export async function probeConfluenceDc(input: MigrationSourceInput): Promise<MigrationSourceProbe> {
  if (!/^https?:\/\//.test(input.baseUrl.trim())) {
    throw new Error("원본 주소는 http:// 또는 https://로 시작해야 합니다");
  }
  if (!input.spaceKey.trim()) throw new Error("스페이스 키를 입력하세요");
  if (!input.token.trim()) throw new Error("접근 토큰을 입력하세요");
  return { spaceName: "제품 문서", homepageId: "16777217", pageCount: SCENARIOS.SMALL.pages };
}

const ARCHIVE_TREE: Record<string, MigrationArchiveEntry[]> = {
  "": [
    { name: "confluence", path: "confluence", type: "DIRECTORY", sizeBytes: null, modifiedAt: "2026-11-20T02:00:00Z" },
    { name: "notion", path: "notion", type: "DIRECTORY", sizeBytes: null, modifiedAt: "2026-11-18T09:30:00Z" },
  ],
  confluence: [
    { name: "site-backup-2026-11.zip", path: "confluence/site-backup-2026-11.zip", type: "FILE", sizeBytes: 1_950_000_000_000, modifiedAt: "2026-11-20T02:00:00Z" },
    { name: "space-ENG-2026-11.zip", path: "confluence/space-ENG-2026-11.zip", type: "FILE", sizeBytes: 12_884_901_888, modifiedAt: "2026-11-19T22:10:00Z" },
    { name: "cloud-backup-2026-10.zip", path: "confluence/cloud-backup-2026-10.zip", type: "FILE", sizeBytes: 408_021_893_120, modifiedAt: "2026-10-31T05:00:00Z" },
  ],
  notion: [
    { name: "Export-acme-Part-1.zip", path: "notion/Export-acme-Part-1.zip", type: "FILE", sizeBytes: 1_073_741_824, modifiedAt: "2026-11-18T09:30:00Z" },
    { name: "Export-acme-Part-2.zip", path: "notion/Export-acme-Part-2.zip", type: "FILE", sizeBytes: 1_073_741_824, modifiedAt: "2026-11-18T09:31:00Z" },
    { name: "Export-acme-Part-3.zip", path: "notion/Export-acme-Part-3.zip", type: "FILE", sizeBytes: 402_653_184, modifiedAt: "2026-11-18T09:31:00Z" },
    { name: "markdown-export-2026-10.zip", path: "notion/markdown-export-2026-10.zip", type: "FILE", sizeBytes: 734_003_200, modifiedAt: "2026-10-12T03:00:00Z" },
  ],
};

function normalizeArchivePath(path: string): string {
  const trimmed = path.trim().replace(/^\/+|\/+$/g, "");
  if (trimmed.split("/").includes("..")) throw new Error("허용된 원본 디렉터리 밖은 읽을 수 없습니다");
  return trimmed;
}

export async function listMigrationArchives(path = ""): Promise<MigrationArchiveListing> {
  const key = normalizeArchivePath(path);
  const entries = ARCHIVE_TREE[key];
  if (!entries) throw new Error("디렉터리가 아닙니다");
  return clone({ rootConfigured: true, path: key, entries, truncated: false });
}

function archiveEntry(path: string): MigrationArchiveEntry | null {
  const key = normalizeArchivePath(path);
  for (const list of Object.values(ARCHIVE_TREE)) {
    const found = list.find((e) => e.path === key);
    if (found) return found;
  }
  return null;
}

const STAGING_CHECK: MigrationPreflightCheck = {
  code: "STAGING_OK",
  level: "OK",
  message: "스테이징 볼륨 여유 412GB · 상한 50GB · 쓰기 가능",
};
const STORAGE_CHECK: MigrationPreflightCheck = {
  code: "WIKI_STORAGE_OK",
  level: "OK",
  message: "위키 저장소 S3 호환(MinIO) — 첨부는 presigned 파트로 저장소에 직접 올립니다",
};

/** 원본 점검 목업 — 경로 이름으로 판별 결과를 흉내낸다(cloud·notion·markdown). */
export async function preflightMigrationSource(input: MigrationPreflightInput): Promise<MigrationPreflightResult> {
  const checks: MigrationPreflightCheck[] = [STAGING_CHECK, STORAGE_CHECK];
  let fingerprint: MigrationPreflightResult["fingerprint"] = null;
  if ((input.historyVersions ?? 0) > 100) {
    checks.push({ code: "HISTORY_OVER_KEEP_COUNT", level: "BLOCK", message: "이력 판 수가 위키 보존 개수(100)를 넘습니다" });
  }
  if (input.provider === "CONFLUENCE_DC") {
    if (!input.source) {
      checks.push({ code: "SOURCE_MISSING", level: "BLOCK", message: "원본 접속 정보가 없습니다" });
    } else {
      try {
        const probe = await probeConfluenceDc(input.source);
        checks.push({ code: "SOURCE_OK", level: "OK", message: `연결됨 — 스페이스 "${probe.spaceName}" · 페이지 ${probe.pageCount ?? "?"}건` });
      } catch (e) {
        checks.push({ code: "SOURCE_INVALID", level: "BLOCK", message: e instanceof Error ? e.message : String(e) });
      }
    }
  } else if (input.provider === "NOTION") {
    if (!input.notion?.token.trim()) {
      checks.push({ code: "SOURCE_MISSING", level: "BLOCK", message: "노션 통합 토큰을 입력하세요" });
    } else {
      checks.push({ code: "SOURCE_NOT_PROBED", level: "INFO", message: "노션 API는 실행할 때 접근을 확인합니다(초당 3회 제한)" });
    }
  } else {
    const location = input.location;
    if (!location || (location.kind === "MOUNT" ? !location.path?.trim() : !location.uri?.trim())) {
      checks.push({ code: "SOURCE_MISSING", level: "BLOCK", message: "원본 위치를 고르세요" });
    } else if (location.kind === "S3") {
      if (!/^s3:\/\/[^/]+\/.+/.test(location.uri ?? "")) {
        checks.push({ code: "SOURCE_PATH_INVALID", level: "BLOCK", message: "S3 위치는 s3://버킷/키 형식이어야 합니다" });
      } else {
        checks.push({ code: "SOURCE_S3_NOT_PROBED", level: "INFO", message: "S3 원본은 실행할 때 읽기를 확인합니다" });
      }
    } else {
      const path = location.parts?.[0]?.path ?? location.path ?? "";
      const entry = archiveEntry(path);
      const lower = path.toLowerCase();
      if (!entry) {
        checks.push({ code: "SOURCE_PATH_INVALID", level: "BLOCK", message: "원본 경로를 찾을 수 없습니다" });
        fingerprint = { provider: null, format: "MISSING", supported: false, reason: "파일이 없습니다", details: {} };
      } else if (entry.type === "DIRECTORY") {
        checks.push({ code: "SOURCE_PATH_INVALID", level: "BLOCK", message: "디렉터리가 아니라 zip 파일을 고르세요" });
        fingerprint = { provider: null, format: "DIRECTORY", supported: false, reason: "디렉터리입니다", details: {} };
      } else if (lower.includes("markdown")) {
        checks.push({ code: "SOURCE_UNSUPPORTED", level: "BLOCK", message: "지원하지 않는 내보내기 포맷입니다(HTML로 다시 내보내세요)" });
        fingerprint = {
          provider: "NOTION_EXPORT",
          format: "NOTION_MARKDOWN_EXPORT",
          supported: false,
          reason: "지원하지 않는 내보내기 포맷입니다(HTML로 다시 내보내세요)",
          details: { sizeBytes: String(entry.sizeBytes ?? 0) },
        };
      } else if (lower.startsWith("notion/")) {
        const supported = input.provider === "NOTION_EXPORT";
        checks.push(
          supported
            ? { code: "SOURCE_OK", level: "OK", message: `노션 HTML 내보내기 · 파트 ${location.parts?.length ?? 1}개` }
            : { code: "SOURCE_PROVIDER_MISMATCH", level: "BLOCK", message: "노션 내보내기입니다 — 원본 종류를 노션 내보내기로 고르세요" },
        );
        fingerprint = {
          provider: "NOTION_EXPORT",
          format: "NOTION_HTML_EXPORT",
          supported,
          reason: supported ? null : "원본 종류가 다릅니다",
          details: { sizeBytes: String(entry.sizeBytes ?? 0), scannedEntries: "48210" },
        };
      } else {
        const cloud = lower.includes("cloud");
        const supported = input.provider === "CONFLUENCE_ARCHIVE";
        checks.push(
          supported
            ? { code: "SOURCE_OK", level: "OK", message: `컨플루언스 XML 백업 · ${cloud ? "Cloud" : "Data Center 8.5"}` }
            : { code: "SOURCE_PROVIDER_MISMATCH", level: "BLOCK", message: "컨플루언스 백업입니다 — 원본 종류를 컨플루언스 백업으로 고르세요" },
        );
        if (cloud && supported) {
          checks.push({
            code: "SOURCE_CLOUD_BACKUP",
            level: "WARN",
            message: "Cloud 백업은 best-effort입니다 — 작성자는 accountId로 대조하고, 못 맞추면 원본 이름으로 표시합니다",
          });
        }
        fingerprint = {
          provider: "CONFLUENCE_ARCHIVE",
          format: "CONFLUENCE_XML_EXPORT",
          supported,
          reason: supported ? null : "원본 종류가 다릅니다",
          details: {
            exportType: lower.includes("space-") ? "space" : "all",
            source: cloud ? "cloud" : "server",
            buildNumber: cloud ? "" : "8803",
            cloud: String(cloud),
            sizeBytes: String(entry.sizeBytes ?? 0),
          },
        };
      }
    }
  }
  if ((input.expectedBytes ?? 0) >= 100 * 1024 ** 3 && input.provider !== "CONFLUENCE_DC") {
    checks.push({ code: "STAGING_BELOW_LIMIT", level: "OK", message: "패스스루 전송이라 스테이징은 2GB 안쪽만 씁니다" });
  }
  return clone({ blocked: checks.some((c) => c.level === "BLOCK"), checks, fingerprint });
}

// ── 잡 ────────────────────────────────────────────────────────

/**
 * 잡 목록. 백엔드 모드는 전역 관리자가 아니면 null(403)을 주지만, 목업에는 판정할 서버가
 * 없으므로 항상 목록을 준다 — 화면은 null만 "권한 없음"으로 다룬다.
 */
export async function listMigrationJobs(): Promise<MigrationJobSummary[] | null> {
  const data = load();
  // 같은 밀리초에 만든 잡은 createdAt이 같다 — 뒤에 넣은 것이 새 것이므로 뒤집고 나서 안정 정렬한다.
  return [...migrationsOf(data)]
    .reverse()
    .map((record) => ({
      id: record.id,
      provider: record.provider,
      targetSpaceId: record.targetSpaceId,
      mode: record.mode,
      status: record.status,
      createdAt: record.createdAt,
      discoveredCount: discovered(record),
      sourceSpaceKey: record.source?.spaceKey ?? null,
    }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .slice(0, 50);
}

/**
 * "새로 만들기" 매핑 — 서버처럼 키 멱등(같은 키가 있으면 그 스페이스를 쓴다). 이관 키는 원본 그대로 쓴다
 * (컨플 "ENG"·"TEAM_A" — 위키가 소문자 규칙 없이 받는다). 대소문자를 바꾸지 않는다.
 */
function ensureSpace(data: WikiData, create: { key: string; name: string }): Space {
  const key = create.key.trim();
  const name = create.name.trim();
  if (!key) throw new Error("새 스페이스 키를 입력하세요");
  if (!name) throw new Error("새 스페이스 이름을 입력하세요");
  const found = data.spaces.find((s) => s.key === key);
  if (found) return found;
  const space: Space = { id: nextId(), key, name, createdAt: new Date().toISOString() };
  data.spaces.push(space);
  return space;
}

export async function createMigrationJob(input: MigrationCreateInput): Promise<MigrationJob> {
  const data = load();
  if (input.provider === "CONFLUENCE_DC" && !input.source) throw new Error("원본 접속 정보가 필요합니다");
  if ((input.provider === "CONFLUENCE_ARCHIVE" || input.provider === "NOTION_EXPORT") && !input.location) {
    throw new Error("원본 위치가 필요합니다");
  }
  if (input.provider !== "CONFLUENCE_DC" && input.provider !== "NOTION" && !input.sourceInstanceId?.trim()) {
    throw new Error("원본 식별자(사이트 호스트·워크스페이스)를 입력하세요");
  }
  if (input.provider === "NOTION" && input.notion && !input.sourceInstanceId?.trim()) {
    throw new Error("원본 식별자(사이트 호스트·워크스페이스)를 입력하세요");
  }
  const limit = input.options?.sourceRateLimit;
  if (limit !== undefined && (limit < 0.1 || limit > (input.provider === "NOTION" ? 3 : 200))) {
    throw new Error(input.provider === "NOTION" ? "노션 API 속도 예산은 초당 3회 이하입니다" : "속도 예산은 초당 0.1~200회입니다");
  }
  const history = input.options?.historyVersions;
  if (history !== undefined && (history < 0 || history > 100)) throw new Error("이력 판 수는 0~100입니다");

  let targetSpaceId = input.targetSpaceId ?? "";
  if (targetSpaceId && !data.spaces.some((s) => s.id === targetSpaceId)) {
    throw new Error("대상 스페이스를 찾을 수 없습니다");
  }
  for (const mapping of input.spaceMappings ?? []) {
    if (mapping.targetSpaceId && !data.spaces.some((s) => s.id === mapping.targetSpaceId)) {
      throw new Error("대상 스페이스를 찾을 수 없습니다");
    }
    if (mapping.createSpace) {
      const space = ensureSpace(data, mapping.createSpace);
      if (!targetSpaceId && mapping.sourceSpaceKey === "*") targetSpaceId = space.id;
    }
  }
  if (!targetSpaceId) targetSpaceId = input.spaceMappings?.find((m) => m.targetSpaceId)?.targetSpaceId ?? "";
  if (!targetSpaceId) throw new Error("대상 스페이스를 고르세요");

  const scale = freshScale(scenarioFor(input.provider));
  // 비밀(토큰·S3 자격증명)은 담지 않는다 — 저장 형태에 자리조차 없다.
  scale.options = clone(input.options ?? {});
  delete (scale.options as Record<string, unknown>).token;
  scale.location = input.location
    ? {
        kind: input.location.kind,
        path: input.location.kind === "MOUNT" ? (input.location.parts?.[0]?.path ?? input.location.path ?? null) : null,
        uri: input.location.kind === "S3" ? (input.location.uri ?? null) : null,
      }
    : null;
  scale.hadSecret = Boolean(input.source?.token || input.notion?.token || input.location?.credentials?.secretAccessKey);
  const record: MigrationJobRecord = {
    id: nextId(),
    provider: input.provider,
    // 서버는 DC면 baseUrl 호스트로 채운다 — 목업도 같은 규칙을 흉내낸다.
    sourceInstanceId: input.sourceInstanceId?.trim() || (input.source ? hostOf(input.source.baseUrl) : null),
    targetSpaceId,
    mode: input.mode,
    status: "PENDING",
    createdAt: new Date().toISOString(),
    startedAt: null,
    completedAt: null,
    source: input.source
      ? { baseUrl: input.source.baseUrl, spaceKey: input.source.spaceKey, spaceName: null, discoveredCount: 0 }
      : null,
    items: [],
    scale,
  };
  migrationsOf(data).push(record);
  persist();
  return migrationJobView(record);
}

/**
 * 발견 시작(비동기) — 즉시 RUNNING을 돌려주고 진행은 `getMigrationStatus`가 당긴다. 도는 중에 다시 누르면
 * 새로 시작하지 않고(멱등), 끝난 뒤 누르면 처음부터 다시 훑는다(항목은 늘지 않는다).
 */
export async function discoverMigrationJob(id: string): Promise<MigrationDiscoverStart> {
  const data = load();
  const record = findMigration(data, id);
  if (record.status !== "PENDING") throw new Error("이미 시작한 잡은 다시 발견할 수 없습니다");
  const scale = scaleOf(record);
  if (scale.discoveryState !== "RUNNING") {
    const wasDone = scale.discoveryState === "DONE";
    scale.discoveryState = "RUNNING";
    scale.discoveryTicks = wasDone ? scenarioOf(record).discoveryTicks - 1 : 0;
    persist();
  }
  return { discovered: discovered(record), enqueued: 0, skipped: 0, state: "RUNNING" };
}

function beginRun(record: MigrationJobRecord, type: MigrationRunType) {
  const scale = scaleOf(record);
  const sc = scenarioOf(record);
  const run: MigrationRun = {
    id: `${record.id}-r${scale.runs.length + 1}`,
    type,
    status: "RUNNING",
    startedAt: new Date().toISOString(),
    completedAt: null,
    discovered: discovered(record),
    changed: type === "FULL" ? discovered(record) : Math.ceil(sc.pages * 0.01),
    deletedCandidates: 0,
  };
  scale.runs.push(run);
  scale.deltaTicks = 0;
  record.status = "RUNNING";
  record.completedAt = null;
  record.startedAt ??= run.startedAt;
}

export async function startMigrationJob(id: string): Promise<MigrationJob> {
  const data = load();
  const record = findMigration(data, id);
  if (scaleOf(record).discoveryState === "RUNNING") {
    throw new Error("원본 발견이 아직 진행 중입니다 — 끝난 뒤 시작하세요");
  }
  // 발견 없이 시작하면 서버는 400 MIGRATION_NOTHING_DISCOVERED를 준다(설계 §1.3).
  if (discovered(record) === 0) throw new Error("발견된 항목이 없습니다. 먼저 원본을 발견하세요");
  if (record.status !== "PENDING") throw new Error("이미 시작한 잡입니다");
  beginRun(record, "FULL");
  persist();
  return migrationJobView(record);
}

/** FULL은 `/start`와 같다. DELTA는 끝난 잡에서 변경분만 다시 훑는다(목업: 1% 변경, 2틱). */
export async function startMigrationRun(id: string, type: MigrationRunType): Promise<MigrationJob> {
  if (type === "FULL") return startMigrationJob(id);
  const data = load();
  const record = findMigration(data, id);
  if (!isFinished(record.status)) throw new Error("끝난 잡에서만 델타 실행을 시작할 수 있습니다");
  if (scaleOf(record).credentialsForgotten) {
    throw new Error("원본 자격증명을 파기한 작업입니다 — 먼저 원본 자격증명을 다시 넣으세요");
  }
  beginRun(record, "DELTA");
  persist();
  return migrationJobView(record);
}

export async function pauseMigrationJob(id: string): Promise<MigrationJob> {
  const data = load();
  const record = findMigration(data, id);
  if (record.status !== "RUNNING") throw new Error("진행 중인 잡만 일시정지할 수 있습니다");
  record.status = "PAUSED";
  persist();
  return migrationJobView(record);
}

export async function resumeMigrationJob(id: string): Promise<MigrationJob> {
  const data = load();
  const record = findMigration(data, id);
  if (record.status !== "PAUSED") throw new Error("일시정지한 잡만 재개할 수 있습니다");
  record.status = "RUNNING";
  persist();
  return migrationJobView(record);
}

export async function cancelMigrationJob(id: string): Promise<MigrationJob> {
  const data = load();
  const record = findMigration(data, id);
  if (isFinished(record.status) || record.status === "CANCELLED") {
    throw new Error("이미 끝난 잡은 취소할 수 없습니다");
  }
  record.status = "CANCELLED";
  record.completedAt = new Date().toISOString();
  const run = scaleOf(record).runs.at(-1);
  if (run && !run.completedAt) {
    run.status = "CANCELLED";
    run.completedAt = record.completedAt;
  }
  persist();
  return migrationJobView(record);
}

/** 잡 상세 — 읽기만 한다(진행은 `getMigrationStatus`만 당긴다). */
export async function getMigrationJob(id: string): Promise<MigrationJob> {
  return migrationJobView(findMigration(load(), id));
}

/** 폴링 진입점 — 이 호출만 시나리오를 진행시킨다. */
export async function getMigrationStatus(id: string): Promise<MigrationJobStatusView> {
  const data = load();
  const record = findMigration(data, id);
  if (advance(record)) persist();
  return statusView(record);
}

/**
 * 링크 정리 재실행. 이미 정리된 문서에는 임시 링크가 남아 있지 않아 손대지 않으므로 **다시 눌러도
 * 안전하다** — 두 번째 실행의 touched가 0인 것이 곧 "고칠 것이 없다"는 뜻이다.
 * 끝나지 않은 잡에는 정리할 결과가 없어 서버가 409를 준다(같은 문구로 거부한다).
 */
export async function rerunMigrationLinkFixup(id: string): Promise<MigrationLinkFixupResult> {
  const data = load();
  const record = findMigration(data, id);
  if (!isFinished(record.status)) {
    throw new Error(`끝난 작업에만 링크 정리를 다시 돌릴 수 있습니다: ${record.status}`);
  }
  const pending = record.jobIssues ?? [];
  record.jobIssues = [];
  persist();
  return { touched: pending.length, failed: 0 };
}

/** 호환 보고서 — 상태를 읽기만 한다. 데드레터는 서버처럼 앞 500건까지만. */
export async function getMigrationReport(id: string): Promise<MigrationReport> {
  const record = findMigration(load(), id);
  const job = migrationJobView(record);
  const summary = issueSummary(record);
  const deadLetters: MigrationDeadLetter[] = deadOrdinals(record)
    .filter((o) => deadStatus(record, o) === "DEAD_LETTER")
    .slice(0, 500)
    .map((o) => {
      const item = itemAt(record, o);
      return {
        itemId: item.id,
        externalObjectId: item.externalObjectId,
        stage: item.stage,
        lastErrorCode: item.lastErrorCode,
        retryCount: item.retryCount,
        deadLetteredAt: record.completedAt,
      };
    });
  return {
    job,
    itemsByStatus: job.counts.byStatus,
    itemsByStage: job.counts.byStage,
    issues: summary.map((row) => ({
      severity: row.severity,
      code: row.code,
      distinctPaths: row.rows,
      occurrences: row.total,
      sampleSourcePath: firstSamplePath(record, row.code),
    })),
    deadLetters,
  };
}

// ── 키셋 목록 ─────────────────────────────────────────────────

function parseAfter(after: string | undefined): number {
  if (after === undefined || after === "") return 0;
  const n = Number(after);
  if (!Number.isInteger(n) || n < 0) throw new Error("잘못된 커서입니다");
  return n;
}

const clampLimit = (limit: number | undefined) => Math.min(Math.max(limit ?? 50, 1), 500);

/**
 * 조건에 맞는 순번을 `after` 다음부터 `limit + 1`개까지 찾는다(한 개 더 = 다음 쪽이 있는가).
 * 데드레터 계열은 배수만, 진행 창 계열은 창 시작부터 훑어 300만 항목에서도 쪽 크기만큼만 일한다.
 */
function findOrdinals(record: MigrationJobRecord, filter: MigrationItemFilter, after: number, want: number): number[] {
  const sc = scenarioOf(record);
  const w = windows(record);
  const out: number[] = [];
  const accept = (o: number) => {
    const item = itemAt(record, o);
    if (filter.status && item.status !== filter.status) return false;
    if (filter.stage && item.stage !== filter.stage) return false;
    if (filter.code && item.lastErrorCode !== filter.code) return false;
    return true;
  };
  const deadOnly =
    filter.status === "DEAD_LETTER" || filter.status === "SKIPPED" || (!!filter.code && sc.deadCodes.includes(filter.code));
  if (deadOnly) {
    const first = Math.floor(after / sc.deadEvery) + 1;
    for (let g = first; g * sc.deadEvery <= w.done && out.length < want; g += 1) {
      if (accept(g * sc.deadEvery)) out.push(g * sc.deadEvery);
    }
    return out;
  }
  if (filter.code === "PARENT_PENDING" || filter.status === "RUNNING" || filter.status === "DEFERRED") {
    for (let o = Math.max(after + 1, w.done + 1); o <= w.deferEnd && out.length < want; o += 1) if (accept(o)) out.push(o);
    return out;
  }
  if (filter.code) return out;
  if (filter.status === "PENDING") {
    // 재시도로 되돌린 데드레터(처리 범위 안) 다음에 아직 손대지 않은 꼬리.
    for (let g = Math.floor(after / sc.deadEvery) + 1; g * sc.deadEvery <= w.done && out.length < want; g += 1) {
      if (accept(g * sc.deadEvery)) out.push(g * sc.deadEvery);
    }
    for (let o = Math.max(after + 1, w.deferEnd + 1); o <= w.total && out.length < want; o += 1) out.push(o);
    return out;
  }
  for (let o = after + 1; o <= w.total && out.length < want; o += 1) if (accept(o)) out.push(o);
  return out;
}

export async function listMigrationItems(id: string, filter: MigrationItemFilter = {}): Promise<MigrationItemPage> {
  const record = findMigration(load(), id);
  const counts = pageCounts(record);
  const total = filter.code ? -1 : filter.status ? (counts.byStatus[filter.status] ?? 0) : discovered(record);
  if (filter.after === undefined) {
    // 예전 page 번호 방식(호환).
    const page = Math.max(filter.page ?? 0, 0);
    const size = 50;
    const ordinals = findOrdinals(record, filter, 0, (page + 1) * size);
    return clone({
      items: ordinals.slice(page * size).map((o) => itemAt(record, o)),
      page,
      size,
      total: filter.code ? -1 : total,
      nextAfter: null,
    });
  }
  const limit = clampLimit(filter.limit);
  const ordinals = findOrdinals(record, filter, parseAfter(filter.after), limit + 1);
  const pageOrdinals = ordinals.slice(0, limit);
  return clone({
    items: pageOrdinals.map((o) => itemAt(record, o)),
    page: -1,
    size: limit,
    total,
    nextAfter: ordinals.length > limit ? String(pageOrdinals[pageOrdinals.length - 1]) : null,
  });
}

/** 표본 순번 k(1..rows)의 원본 순번. 데드레터 코드는 그 코드의 k번째 데드레터다. */
function sampleOrdinal(sc: Scenario, code: string, k: number): number | null {
  if (code === BLOB_DEAD_CODE) return k * sc.blobDeadEvery;
  const ci = sc.deadCodes.indexOf(code);
  if (ci >= 0) return (ci + 1 + sc.deadCodes.length * (k - 1)) * sc.deadEvery;
  const def = sc.issues.find((d) => d.code === code);
  return def ? def.offset + def.every * (k - 1) : null;
}

function samplePath(sc: Scenario, code: string, o: number): string {
  if (code === BLOB_DEAD_CODE) return `attachment:첨부-${o}`;
  const def = sc.issues.find((d) => d.code === code);
  return def ? def.path(o) : `page:${100000 + o}`;
}

function firstSamplePath(record: MigrationJobRecord, code: string): string | null {
  const sc = scenarioOf(record);
  const o = sampleOrdinal(sc, code, 1);
  return o === null ? null : samplePath(sc, code, o);
}

/**
 * 이슈 집계 + 코드별 표본 키셋. 표본은 코드마다 1,000행까지만 있고 그 뒤는 overflow로만 센다(서버 상한).
 * 커서는 표본 순번 k다. 목업은 code 없는 표본 조회를 빈 목록으로 답한다(화면은 항상 코드를 골라 부른다).
 */
export async function listMigrationIssues(id: string, filter: MigrationIssueFilter = {}): Promise<MigrationIssuesPage> {
  const record = findMigration(load(), id);
  const sc = scenarioOf(record);
  const summary = issueSummary(record);
  const row = filter.code ? summary.find((r) => r.code === filter.code) : undefined;
  if (!row) return clone({ summary, samples: [], nextAfter: null });
  const limit = clampLimit(filter.limit);
  const from = parseAfter(filter.after) + 1;
  const to = Math.min(row.rows, from + limit - 1);
  const samples: MigrationIssueSample[] = [];
  for (let k = from; k <= to; k += 1) {
    const o = sampleOrdinal(sc, row.code, k) ?? k;
    samples.push({
      id: String(k),
      itemId: `${record.id}-${o}`,
      severity: row.severity,
      code: row.code,
      sourcePath: samplePath(sc, row.code, o),
      occurrences: 1,
      createdAt: record.startedAt,
    });
  }
  return clone({ summary, samples, nextAfter: to < row.rows ? String(to) : null });
}

export async function listMigrationBlobs(id: string, filter: MigrationBlobFilter = {}): Promise<MigrationBlobPage> {
  const record = findMigration(load(), id);
  const sc = scenarioOf(record);
  const total = scaleOf(record).discoveryState === "IDLE" ? 0 : Math.floor((sc.blobs * discovered(record)) / sc.pages);
  const limit = clampLimit(filter.limit);
  const done = blobsDone(record);
  let b = parseAfter(filter.after) + 1;
  if (filter.status === "RUNNING" || filter.status === "PENDING") b = Math.max(b, done + 1);
  // 첨부 데드레터는 배수만 훑는다 — 2,000만 개를 처음부터 걸으면 안 된다.
  const deadStep = filter.status === "DEAD_LETTER" && sc.blobDeadEvery > 0 ? sc.blobDeadEvery : 1;
  if (deadStep > 1) b = Math.ceil(b / deadStep) * deadStep;
  if (filter.status === "DEAD_LETTER" && deadStep === 1) b = total + 1;
  const items: MigrationBlob[] = [];
  let more = false;
  for (; b <= total; b += deadStep) {
    const status = blobStatusAt(record, b);
    if (filter.status && status !== filter.status) {
      if (filter.status === "COMPLETED" && b > done) break;
      continue;
    }
    if (items.length === limit) {
      more = true;
      break;
    }
    // 크기 분포는 기획 §A-2를 흉내낸다 — 대부분 작고, 드물게 GB급.
    const size = b % 400_000 === 0 ? 3_221_225_472 : b % 1000 === 0 ? 157_286_400 : b % 15 === 0 ? 734_003 : 35_840;
    items.push({
      id: String(b),
      itemId: `${record.id}-${Math.ceil((b * sc.pages) / sc.blobs)}`,
      filename: `첨부-${b}.${b % 3 === 0 ? "pdf" : b % 3 === 1 ? "png" : "zip"}`,
      mediaType: b % 3 === 0 ? "application/pdf" : b % 3 === 1 ? "image/png" : "application/zip",
      declaredSize: size,
      transferredBytes: status === "COMPLETED" ? size : status === "RUNNING" ? Math.floor(size / 2) : 0,
      stage: status === "COMPLETED" ? "DONE" : "TRANSFER",
      status,
      retryCount: status === "DEAD_LETTER" ? 8 : 0,
      nextAttemptAt: null,
      targetAttachmentId: status === "COMPLETED" && record.mode === "IMPORT" ? `att-${record.id}-${b}` : null,
      lastErrorCode: status === "DEAD_LETTER" ? BLOB_DEAD_CODE : null,
    });
  }
  return clone({ items, size: limit, total, nextAfter: more ? items[items.length - 1].id : null });
}

// ── 재시도·건너뛰기(W5) ───────────────────────────────────────

function ordinalOfItemId(record: MigrationJobRecord, itemId: string): number {
  const prefix = `${record.id}-`;
  const o = itemId.startsWith(prefix) ? Number(itemId.slice(prefix.length)) : NaN;
  if (!Number.isInteger(o)) throw new Error("이 잡의 항목이 아닙니다");
  return o;
}

function applySelection(record: MigrationJobRecord, selection: MigrationItemSelection, status: MigrationItemStatus): number {
  const scale = scaleOf(record);
  const sc = scenarioOf(record);
  const target = (o: number) => isDead(sc, o) && o <= scale.pagesDone && deadStatus(record, o) === "DEAD_LETTER";
  if (selection.ids && selection.ids.length > 0) {
    let affected = 0;
    for (const id of selection.ids) {
      const o = ordinalOfItemId(record, id);
      if (!target(o)) continue;
      scale.overrides[String(o)] = status;
      affected += 1;
    }
    return affected;
  }
  const code = selection.filter?.code;
  const candidates = deadOrdinals(record).filter((o) => target(o) && (!code || deadCodeOf(sc, o) === code));
  if (candidates.length === 0) return 0;
  if (code) {
    scale.bulk.push({ code, status, upTo: scale.pagesDone });
  } else {
    for (const c of sc.deadCodes) scale.bulk.push({ code: c, status, upTo: scale.pagesDone });
  }
  return candidates.length;
}

/** 데드레터 재시도 — 끝난 잡이면 다시 RUNNING이 되어 다음 폴링에 처리된다. */
export async function retryMigrationItems(id: string, selection: MigrationItemSelection): Promise<MigrationItemActionResult> {
  const data = load();
  const record = findMigration(data, id);
  if (record.status === "CANCELLED") throw new Error("취소한 잡은 재시도할 수 없습니다");
  if (scaleOf(record).credentialsForgotten) {
    throw new Error("원본 자격증명을 파기한 작업입니다 — 먼저 원본 자격증명을 다시 넣으세요");
  }
  const affected = applySelection(record, selection, "PENDING");
  if (affected > 0 && isFinished(record.status)) {
    record.status = "RUNNING";
    record.completedAt = null;
  }
  persist();
  return { affected, jobStatus: record.status };
}

/**
 * 첨부 재시도 — 끝난 문서에 매달린 첨부 데드레터만 되돌린다(서버와 같은 409: PENDING·CANCELLED·비밀 파기).
 * 다음 폴링에 끝나고, 첨부 데드레터가 더 없으면 잡은 COMPLETED로 바뀐다. 목업 규모(50건)는 늘 동기(200)다.
 */
export async function retryMigrationBlobs(
  id: string,
  selection: MigrationBlobRetrySelection,
): Promise<MigrationBlobRetryResult> {
  if (!selection.ids?.length && !selection.all && !selection.errorCode) throw new Error("재시도할 첨부를 고르세요");
  const data = load();
  const record = findMigration(data, id);
  if (record.status === "PENDING" || record.status === "CANCELLED") {
    throw new Error("시작하지 않았거나 취소한 작업은 첨부를 재시도할 수 없습니다");
  }
  const scale = scaleOf(record);
  if (scale.credentialsForgotten) {
    throw new Error("원본 자격증명을 파기한 작업입니다 — 먼저 원본 자격증명을 다시 넣으세요");
  }
  const wanted = selection.ids?.length ? new Set(selection.ids) : null;
  const targets = deadBlobOrdinals(record).filter(
    (b) =>
      deadBlobStatus(record, b) === "DEAD_LETTER" &&
      (!wanted || wanted.has(String(b))) &&
      (!selection.errorCode || selection.errorCode === BLOB_DEAD_CODE),
  );
  scale.blobOverrides ??= {};
  for (const b of targets) scale.blobOverrides[String(b)] = "PENDING";
  if (targets.length > 0 && isFinished(record.status)) {
    record.status = "RUNNING";
    record.completedAt = null;
  }
  persist();
  const sc = scenarioOf(record);
  const items = new Set(targets.map((b) => Math.ceil((b * sc.pages) / sc.blobs)));
  return {
    accepted: false,
    estimated: targets.length,
    affectedBlobs: targets.length,
    affectedItems: items.size,
    jobStatus: record.status,
  };
}

/** 파기한 원본 비밀을 다시 넣는다 — 값은 저장하지 않고 "다시 있다"만 기록한다. */
export async function updateMigrationCredentials(id: string, secret: string): Promise<void> {
  if (!secret.trim()) throw new Error("원본 자격증명을 입력하세요");
  const data = load();
  const scale = scaleOf(findMigration(data, id));
  scale.credentialsForgotten = false;
  scale.hadSecret = true;
  persist();
}

/** 건너뛰기 — 사유 필수. 승인된 손실이라 잡은 경고 완료가 될 수 있다. */
export async function skipMigrationItems(
  id: string,
  selection: MigrationItemSelection,
  reason: string,
): Promise<MigrationItemActionResult> {
  if (!reason.trim()) throw new Error("건너뛰는 사유를 입력하세요");
  const data = load();
  const record = findMigration(data, id);
  const affected = applySelection(record, selection, "SKIPPED");
  if (affected > 0 && isFinished(record.status)) record.status = finalStatus(record);
  persist();
  return { affected, jobStatus: record.status };
}

// ── 대조(W5) ──────────────────────────────────────────────────

function reconciliationOf(record: MigrationJobRecord): MigrationReconciliation {
  if (!isFinished(record.status)) throw new Error("끝난 잡에서만 대조 리포트를 만들 수 있습니다");
  // 서버는 비동기로 계산한다 — 첫 요청은 RUNNING(행 없음), 그다음부터 READY.
  if (scaleOf(record).reconRequests <= 1) {
    return { status: "RUNNING", error: null, generatedAt: null, rows: [], gapCount: 0, explained: false };
  }
  const sc = scenarioOf(record);
  const counts = pageCounts(record).byStatus;
  const done = counts.COMPLETED ?? 0;
  const dead = counts.DEAD_LETTER ?? 0;
  const skipped = counts.SKIPPED ?? 0;
  const wikiWrites = record.mode === "IMPORT";
  const bDone = blobsDone(record);
  const bytesDone = Math.floor((sc.bytes * scaleOf(record).pagesDone) / sc.pages);
  // 실제 이관은 위키에서 첨부 1건이 사라진 상태를 흉내낸다(AC-5.2) — 이슈로 설명되지 않는 차이.
  const missingBlob = wikiWrites ? 1 : 0;
  const missingBytes = wikiWrites ? 35_840 : 0;
  const rows: MigrationReconciliation["rows"] = [
    {
      metric: "PAGES",
      source: discovered(record),
      ledgerDone: done,
      ledgerDeadLetter: dead,
      ledgerSkipped: skipped,
      wiki: wikiWrites ? done : null,
      gap: discovered(record) - done - dead - skipped,
    },
    {
      metric: "ATTACHMENTS",
      source: sc.blobs,
      ledgerDone: bDone,
      ledgerDeadLetter: 0,
      ledgerSkipped: 0,
      wiki: wikiWrites ? bDone - missingBlob : null,
      gap: sc.blobs - (bDone - missingBlob),
    },
    {
      metric: "BYTES",
      source: sc.bytes,
      ledgerDone: bytesDone,
      ledgerDeadLetter: 0,
      ledgerSkipped: 0,
      wiki: wikiWrites ? bytesDone - missingBytes : null,
      gap: sc.bytes - (bytesDone - missingBytes),
    },
  ];
  const gapCount = rows.filter((r) => r.gap !== 0).length;
  return { status: "READY", error: null, generatedAt: new Date().toISOString(), rows, gapCount, explained: gapCount === 0 };
}

export async function getMigrationReconciliation(
  id: string,
  options: { refresh?: boolean } = {},
): Promise<MigrationReconciliation> {
  const data = load();
  const record = findMigration(data, id);
  if (!isFinished(record.status)) throw new Error("끝난 잡에서만 대조 리포트를 만들 수 있습니다");
  const scale = scaleOf(record);
  scale.reconRequests = options.refresh ? 1 : scale.reconRequests + 1;
  persist();
  return clone(reconciliationOf(record));
}

const METRIC_LABEL: Record<string, string> = { PAGES: "페이지", ATTACHMENTS: "첨부", BYTES: "바이트" };

export async function downloadMigrationReconciliationCsv(id: string): Promise<MigrationCsvFile> {
  const recon = reconciliationOf(findMigration(load(), id));
  if (recon.status !== "READY") throw new Error("대조 리포트가 아직 준비되지 않았습니다");
  const lines = [
    "구분,원본,원장 완료,원장 데드레터,원장 건너뜀,위키 실측,차이",
    ...recon.rows.map((r) =>
      [METRIC_LABEL[r.metric] ?? r.metric, r.source, r.ledgerDone, r.ledgerDeadLetter, r.ledgerSkipped, r.wiki ?? "", r.gap].join(","),
    ),
  ];
  return { filename: `migration-${id}-reconciliation.csv`, content: `${lines.join("\n")}\n` };
}

// ── 실행 이력·삭제 후보(W6) ───────────────────────────────────

export async function listMigrationRuns(id: string): Promise<MigrationRun[] | null> {
  return clone([...scaleOf(findMigration(load(), id)).runs].reverse());
}

function guardOf(record: MigrationJobRecord) {
  const threshold = Math.min(1000, Math.ceil(discovered(record) * 0.02));
  return { threshold, exceeded: scaleOf(record).deleteCandidates > threshold };
}

function candidateAt(record: MigrationJobRecord, c: number): MigrationDeleteCandidate {
  const scale = scaleOf(record);
  return {
    id: String(c),
    externalObjectId: String(900000 + c),
    title: `원본에서 사라진 문서 ${c}`,
    targetPageId: record.mode === "IMPORT" ? `mig-${record.id}-${c}` : null,
    status: scale.deleteState[String(c)] ?? scale.deleteAllState ?? "PENDING",
    detectedAt: scale.runs.at(-1)?.completedAt ?? null,
  };
}

export async function listMigrationDeleteCandidates(
  id: string,
  filter: { after?: string; limit?: number } = {},
): Promise<MigrationDeleteCandidatePage> {
  const record = findMigration(load(), id);
  const total = scaleOf(record).deleteCandidates;
  const limit = clampLimit(filter.limit);
  const from = parseAfter(filter.after) + 1;
  const to = Math.min(total, from + limit - 1);
  const items: MigrationDeleteCandidate[] = [];
  for (let c = from; c <= to; c += 1) items.push(candidateAt(record, c));
  const guard = guardOf(record);
  return clone({
    items,
    total,
    nextAfter: to < total ? String(to) : null,
    guardExceeded: guard.exceeded,
    guardThreshold: guard.threshold,
  });
}

/** 승인 → 위키 휴지통(복구 가능). 보고 전용 잡·가드 초과 미확인은 거부한다(D-07). */
export async function approveMigrationDeletes(
  id: string,
  input: { ids?: string[]; all?: boolean; confirmLargeDelete?: boolean },
): Promise<MigrationDeleteApproveResult> {
  const data = load();
  const record = findMigration(data, id);
  const scale = scaleOf(record);
  if (scale.options.propagateDeletes !== "TRASH") {
    throw new Error("삭제 전파가 꺼진 잡입니다 — 원본 삭제는 보고만 합니다");
  }
  const guard = guardOf(record);
  if (input.all) {
    if (guard.exceeded && !input.confirmLargeDelete) {
      throw new Error(`삭제 후보가 ${guard.threshold.toLocaleString("ko-KR")}건을 넘습니다 — 대량 삭제 확인이 필요합니다`);
    }
    const pending = scale.deleteAllState === null ? scale.deleteCandidates - Object.keys(scale.deleteState).length : 0;
    scale.deleteAllState = "TRASHED";
    persist();
    return { approved: pending, trashed: pending, rejected: 0 };
  }
  let approved = 0;
  for (const cid of input.ids ?? []) {
    const c = Number(cid);
    if (!Number.isInteger(c) || c < 1 || c > scale.deleteCandidates) continue;
    if ((scale.deleteState[cid] ?? scale.deleteAllState ?? "PENDING") !== "PENDING") continue;
    scale.deleteState[cid] = "TRASHED";
    approved += 1;
  }
  persist();
  return { approved, trashed: approved, rejected: 0 };
}
