// 백엔드(wiki-backend) DTO ↔ 프론트 도메인 타입 순수 변환. 부수효과 없음.
import type {
  AlmIssueCard,
  AlmRegistryValue,
  AlmStatusKind,
  Comment,
  MigrationArchiveListing,
  MigrationBlob,
  MigrationDeadLetter,
  MigrationDeleteCandidate,
  MigrationIssueCount,
  MigrationIssueSample,
  MigrationJobOptions,
  MigrationJobStatusView,
  MigrationPreflightResult,
  MigrationReconciliation,
  MigrationRun,
  MigrationTrackCounts,
  MigrationIssueSummary,
  MigrationItem,
  MigrationItemStatus,
  MigrationJob,
  MigrationJobIssue,
  MigrationJobStatus,
  MigrationJobSummary,
  MigrationMode,
  MigrationProvider,
  MigrationReport,
  MigrationSourceSummary,
  MigrationStage,
  Page,
  PageNode,
  PageStatus,
  PageType,
  PageVersion,
  Space,
} from "./types";

export function toClientId(n: number): string {
  return String(n);
}
export function toBackendId(s: string): number {
  const n = Number(s);
  if (!Number.isInteger(n)) throw new Error(`잘못된 백엔드 id: ${s}`);
  return n;
}

interface SpaceDto {
  id: number;
  key: string;
  name: string;
  description?: string | null;
  ownerId?: number | string | null;
  /** V41 — 구버전 백엔드 응답에는 없다(빈 배열로 접는다). */
  labels?: string[] | null;
  /** 2026-12 WIKI-4 — 구버전 응답에는 없다(빈 문자열로 접고 화면이 "-"로 보인다). */
  createdAt?: string | null;
}
export function mapSpace(dto: SpaceDto): Space {
  return {
    id: toClientId(dto.id),
    key: dto.key,
    name: dto.name,
    description: dto.description ?? undefined,
    ownerId: dto.ownerId === null || dto.ownerId === undefined ? null : String(dto.ownerId),
    labels: dto.labels ?? [],
    createdAt: dto.createdAt ?? "",
  };
}

export interface PageDto {
  /** 보관 시각(W23) — 구버전 응답에는 없다. */
  archivedAt?: string | null;
  id: number; spaceId: number; parentId: number | null; title: string; content: string; version: number;
  /** V9 형제 순서 — 구버전 응답 호환을 위해 optional */
  position?: number;
  /** 백엔드 V2에서 추가. 없던 시절 응답 호환을 위해 optional로 둔다. */
  type?: PageType; status?: PageStatus;
  /** V10 — 이모지 아이콘·조회수. 구버전 응답 호환 optional. */
  icon?: string | null; views?: number;
  /** V33 소유자·검증(W27-5). 서버는 verifiedUntil을 TIMESTAMPTZ로 준다 — 화면은 날짜만 쓴다. */
  ownerId?: number | string | null;
  verifiedAt?: string | null;
  verifiedBy?: number | string | null;
  verifiedUntil?: string | null;
  /** V36 원본 작성자 표시(W29 M3). 대조된 문서·구버전 응답에는 없다. */
  importedAuthorName?: string | null;
  importedSourceUrl?: string | null;
  /** 내가 고칠 수 있는가 — 단건 GET에서만 채운다. 그 밖에는 null(모름). */
  canEdit?: boolean | null;
  /** 2026-12 WIKI-4 메타 — 구버전 응답에는 없다(빈 문자열로 접는다). */
  createdBy?: number | null;
  updatedBy?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** 숫자 사용자 id → 프론트 string id. 없으면(구버전 응답·시스템 작성) 빈 문자열 — 화면이 폴백한다. */
function optionalUserId(n: number | null | undefined): string {
  return n === null || n === undefined ? "" : toClientId(n);
}

/**
 * 서버의 TIMESTAMPTZ("2026-12-03T00:00:00Z")를 화면이 쓰는 날짜("2026-12-03")로 자른다.
 *
 * 검증 유효기간은 사람이 고른 **날짜**다. 시각을 그대로 들고 다니면 만료 비교가 브라우저
 * 타임존에 따라 하루씩 흔들린다 — 목업 모드는 애초에 날짜만 저장하므로 두 모드가 갈린다.
 */
function toDateOnly(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return iso.slice(0, 10);
}
export function mapPage(dto: PageDto): Page {
  return {
    id: toClientId(dto.id),
    spaceId: toClientId(dto.spaceId),
    parentId: dto.parentId === null ? null : toClientId(dto.parentId),
    // 백엔드 V2(page.type/status)가 주는 값을 그대로 쓴다. 필드가 없는 구버전 응답은
    // 도입 이전 기본값(page/published)으로 읽는다.
    type: dto.type ?? "page",
    status: dto.status ?? "published",
    title: dto.title,
    body: dto.content,
    version: dto.version,
    icon: dto.icon ?? null,
    views: dto.views,
    position: dto.position ?? 0,
    // 구버전 서버는 메타를 안 보낸다 → 빈 문자열. 화면은 빈 값을 "-"/작성자 생략으로 방어한다.
    createdBy: optionalUserId(dto.createdBy),
    updatedBy: optionalUserId(dto.updatedBy),
    createdAt: dto.createdAt ?? "",
    updatedAt: dto.updatedAt ?? "",
    archivedAt: dto.archivedAt ?? null,
    ownerId: dto.ownerId === null || dto.ownerId === undefined ? null : String(dto.ownerId),
    verifiedAt: dto.verifiedAt ?? null,
    verifiedBy:
      dto.verifiedBy === null || dto.verifiedBy === undefined ? null : String(dto.verifiedBy),
    verifiedUntil: toDateOnly(dto.verifiedUntil),
    importedAuthorName: dto.importedAuthorName ?? null,
    importedSourceUrl: dto.importedSourceUrl ?? null,
    canEdit: typeof dto.canEdit === "boolean" ? dto.canEdit : null,
  };
}

export interface TreeItemDto { id: number; parentId: number | null; title: string; type?: PageType; status?: PageStatus   /** V9 형제 순서 — 구버전 응답 호환을 위해 optional */
  position?: number;
  /** V10 — 트리에 이모지 아이콘 표시용. */
  icon?: string | null;
  /** 2026-08-29 — 폴더 화면의 "마지막 편집" 열. 구버전 응답 호환을 위해 optional. */
  updatedBy?: number | null;
  updatedAt?: string | null;
}
export function mapPageTree(items: TreeItemDto[]): Page[] {
  // V9부터 서버가 형제 순서(position)를 저장한다(P1-001). 없던 시절 응답은 index+1 폴백.
  return items.map((it, i) => ({
    id: toClientId(it.id),
    spaceId: "",
    parentId: it.parentId === null ? null : toClientId(it.parentId),
    type: it.type ?? "page",
    status: it.status ?? "published",
    title: it.title,
    icon: it.icon ?? null,
    body: "",
    version: 1,
    position: it.position ?? i + 1,
    createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  }));
}

interface RevMetaDto {
  version: number;
  editedBy: number;
  createdAt: string;
  /** 변경 요약(V17) — 선택 입력이라 대개 없다. */
  changeNote?: string | null;
  editedByName?: string | null;
}
export function mapVersionMeta(dto: RevMetaDto, pageId: string): PageVersion {
  return {
    id: `${pageId}:${dto.version}`, pageId, version: dto.version,
    title: "", body: "",
    savedBy: toClientId(dto.editedBy), savedByName: dto.editedByName ?? null, savedAt: dto.createdAt,
    changeNote: dto.changeNote ?? undefined,
  };
}
interface RevFullDto {
  version: number;
  title: string;
  content: string;
  editedBy: number;
  editedByName?: string | null;
  /** 2026-10 추가 — 목록 첫 쪽 밖의 버전을 주소로 열어도 시각·요약을 보이기 위해. 구버전 응답엔 없다. */
  createdAt?: string | null;
  changeNote?: string | null;
}
export function mapVersionFull(dto: RevFullDto, pageId: string, savedAt = ""): PageVersion {
  return {
    id: `${pageId}:${dto.version}`, pageId, version: dto.version,
    title: dto.title, body: dto.content,
    savedBy: toClientId(dto.editedBy), savedByName: dto.editedByName ?? null,
    savedAt: dto.createdAt ?? savedAt,
    changeNote: dto.changeNote ?? undefined,
  };
}

/** 게이트웨이 429에 서버 문구가 없을 때의 기본 안내. */
export const RATE_LIMITED_MESSAGE = "요청이 너무 많습니다. 잠시 후 다시 시도하세요.";

/** 서버 `{"error"}`가 한국어 문장이면 그대로, 아니면(영문 기본 문구·빈 값) null — 사용자에게는 한국어만 보인다. */
export function koreanServerMessage(body: unknown): string | null {
  const msg = (body as { error?: unknown } | null)?.error;
  return typeof msg === "string" && /[가-힣]/.test(msg) ? msg : null;
}

export function extractError(status: number, body: unknown): string {
  const msg = (body as { error?: string } | null)?.error;
  if (typeof msg === "string" && msg) return msg;
  if (status === 409) return "다른 사용자가 먼저 수정했습니다. 새로고침 후 다시 시도하세요.";
  if (status === 429) return RATE_LIMITED_MESSAGE;
  if (status === 403) return "권한이 없습니다.";
  if (status === 404) return "찾을 수 없습니다.";
  return `요청 실패(${status})`;
}

export interface CommentDto {
  id: number;
  pageId: number;
  parentId: number | null;
  authorId: number;
  authorName: string;
  body: string;
  createdAt: string;
  /** 서버의 editedAt — 수정된 적 없으면 null(프론트 "(수정됨)" 표시 근거). */
  updatedAt: string | null;
  /** W21-4 인라인 댓글 — 구버전 응답 호환을 위해 optional. */
  anchorType?: string;
  anchorQuote?: string | null;
  anchorOccurrence?: number | null;
  resolvedAt?: string | null;
  reactions?: Array<{ emoji: string; count: number; reacted: boolean }>;
}

/** 지연 트리 노드 DTO — PageTreeItem + childCount(2026-08-28). */
export interface PageNodeDto extends TreeItemDto {
  childCount: number;
}

export function mapPageNode(dto: PageNodeDto): PageNode {
  return {
    id: toClientId(dto.id),
    parentId: dto.parentId === null || dto.parentId === undefined ? null : toClientId(dto.parentId),
    title: dto.title,
    type: dto.type ?? "page",
    status: dto.status ?? "published",
    position: dto.position ?? 0,
    icon: dto.icon ?? null,
    updatedBy: dto.updatedBy === null || dto.updatedBy === undefined ? undefined : toClientId(dto.updatedBy),
    updatedAt: dto.updatedAt ?? undefined,
    childCount: dto.childCount ?? 0,
  };
}

export function mapComment(dto: CommentDto): Comment {
  return {
    id: toClientId(dto.id),
    pageId: toClientId(dto.pageId),
    parentId: dto.parentId === null || dto.parentId === undefined ? null : toClientId(dto.parentId),
    authorId: toClientId(dto.authorId),
    authorName: dto.authorName,
    body: dto.body,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt ?? null,
    anchorType: dto.anchorType === "inline" ? "inline" : "page",
    anchorQuote: dto.anchorQuote ?? null,
    anchorOccurrence: dto.anchorOccurrence ?? null,
    resolvedAt: dto.resolvedAt ?? null,
    reactions: dto.reactions ?? [],
  };
}

// ── 마이그레이션(M1) ─────────────────────────────────────────
// 백엔드는 id를 Long으로 준다 — 문자열 변환은 **이 경계에서만** 한다(설계 §2).
// 집계 맵의 키(PENDING·EXTRACT…)는 enum 이름 그대로 통과시킨다.

export interface MigrationSourceDto {
  /** DC REST 원본만 채워진다 — 아카이브·노션 원본은 null(WIKI-2). */
  baseUrl?: string | null;
  spaceKey?: string | null;
  spaceName?: string | null;
  discoveredCount?: number | null;
  /** WIKI-2 — 아카이브 원본 위치(자격증명 없음). */
  location?: { kind?: "MOUNT" | "S3" | null; path?: string | null; uri?: string | null } | null;
  hasCredentials?: boolean | null;
  credentialsForgotten?: boolean | null;
}

export interface MigrationJobDto {
  id: number;
  provider: MigrationProvider;
  sourceInstanceId?: string | null;
  targetSpaceId: number;
  mode: MigrationMode;
  status: MigrationJobStatus;
  itemCount?: number | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string | null;
  /** §1.3 확장. 구버전 응답에는 없다 — 토큰은 어떤 경우에도 오지 않는다. */
  source?: MigrationSourceDto | null;
  counts?: { byStatus?: Record<string, number>; byStage?: Record<string, number> } | null;
  /** 잡 단위 손실. 서버는 항상 배열(대개 빈 배열)을 주지만 구버전 응답에는 필드가 없다. */
  jobIssues?: MigrationJobIssue[] | null;
  /** WIKI-2 — 서버가 아직 싣지 않으면 없다(화면은 "모름"). */
  options?: MigrationJobOptions | null;
  location?: { kind?: "MOUNT" | "S3" | null; path?: string | null; uri?: string | null } | null;
}

export interface MigrationJobSummaryDto {
  id: number;
  provider: MigrationProvider;
  targetSpaceId: number;
  mode: MigrationMode;
  status: MigrationJobStatus;
  createdAt?: string | null;
  discoveredCount?: number | null;
  sourceSpaceKey?: string | null;
}

export interface MigrationItemDto {
  id: number;
  jobId: number;
  externalObjectId: string;
  sourceVersion?: string | null;
  stage: MigrationStage;
  status: MigrationItemStatus;
  retryCount?: number | null;
  nextAttemptAt?: string | null;
  targetPageId?: number | null;
  lastErrorCode?: string | null;
}

export interface MigrationDeadLetterDto {
  itemId: number;
  externalObjectId: string;
  stage: MigrationStage;
  lastErrorCode?: string | null;
  retryCount?: number | null;
  deadLetteredAt?: string | null;
}

export interface MigrationReportDto {
  job: MigrationJobDto;
  itemsByStatus?: Record<string, number> | null;
  itemsByStage?: Record<string, number> | null;
  issues?: MigrationIssueSummary[] | null;
  deadLetters?: MigrationDeadLetterDto[] | null;
}

export function mapMigrationSource(dto: MigrationSourceDto | null | undefined): MigrationSourceSummary | null {
  // 아카이브·노션 원본은 주소·키가 없다 — DC 요약으로 보이면 "null 이관" 같은 제목이 뜬다.
  if (!dto || !dto.baseUrl || !dto.spaceKey) return null;
  return {
    baseUrl: dto.baseUrl,
    spaceKey: dto.spaceKey,
    spaceName: dto.spaceName ?? null,
    discoveredCount: dto.discoveredCount ?? 0,
  };
}

export function mapMigrationJob(dto: MigrationJobDto): MigrationJob {
  return {
    id: toClientId(dto.id),
    provider: dto.provider,
    sourceInstanceId: dto.sourceInstanceId ?? null,
    targetSpaceId: toClientId(dto.targetSpaceId),
    mode: dto.mode,
    status: dto.status,
    itemCount: dto.itemCount ?? 0,
    startedAt: dto.startedAt ?? null,
    completedAt: dto.completedAt ?? null,
    createdAt: dto.createdAt ?? null,
    source: mapMigrationSource(dto.source),
    counts: {
      byStatus: dto.counts?.byStatus ?? {},
      byStage: dto.counts?.byStage ?? {},
    },
    // 필드가 없는 구버전 응답과 "손실이 없다"를 같게 다룬다 — 화면은 둘 다 섹션을 그리지 않는다.
    jobIssues: (dto.jobIssues ?? []).map((issue) => ({
      severity: issue.severity,
      code: issue.code,
      sourcePath: issue.sourcePath,
      occurrences: issue.occurrences ?? 0,
    })),
    options: dto.options ?? null,
    location: mapLocation(dto.source?.location ?? dto.location),
    credentialsForgotten: dto.source?.credentialsForgotten === true,
  };
}

function mapLocation(
  loc: { kind?: "MOUNT" | "S3" | null; path?: string | null; uri?: string | null } | null | undefined,
): MigrationJob["location"] {
  return loc?.kind ? { kind: loc.kind, path: loc.path ?? null, uri: loc.uri ?? null } : null;
}

export function mapMigrationJobSummary(dto: MigrationJobSummaryDto): MigrationJobSummary {
  return {
    id: toClientId(dto.id),
    provider: dto.provider,
    targetSpaceId: toClientId(dto.targetSpaceId),
    mode: dto.mode,
    status: dto.status,
    createdAt: dto.createdAt ?? null,
    discoveredCount: dto.discoveredCount ?? 0,
    sourceSpaceKey: dto.sourceSpaceKey ?? null,
  };
}

export function mapMigrationItem(dto: MigrationItemDto): MigrationItem {
  return {
    id: toClientId(dto.id),
    jobId: toClientId(dto.jobId),
    externalObjectId: dto.externalObjectId,
    sourceVersion: dto.sourceVersion ?? null,
    stage: dto.stage,
    status: dto.status,
    retryCount: dto.retryCount ?? 0,
    nextAttemptAt: dto.nextAttemptAt ?? null,
    targetPageId: dto.targetPageId === null || dto.targetPageId === undefined ? null : toClientId(dto.targetPageId),
    lastErrorCode: dto.lastErrorCode ?? null,
  };
}

export function mapMigrationDeadLetter(dto: MigrationDeadLetterDto): MigrationDeadLetter {
  return {
    itemId: toClientId(dto.itemId),
    externalObjectId: dto.externalObjectId,
    stage: dto.stage,
    lastErrorCode: dto.lastErrorCode ?? null,
    retryCount: dto.retryCount ?? 0,
    deadLetteredAt: dto.deadLetteredAt ?? null,
  };
}

export function mapMigrationReport(dto: MigrationReportDto): MigrationReport {
  return {
    job: mapMigrationJob(dto.job),
    itemsByStatus: dto.itemsByStatus ?? {},
    itemsByStage: dto.itemsByStage ?? {},
    issues: (dto.issues ?? []).map((i) => ({ ...i, sampleSourcePath: i.sampleSourcePath ?? null })),
    deadLetters: (dto.deadLetters ?? []).map(mapMigrationDeadLetter),
  };
}

// ── 이관 WIKI-2(2TB+) — 상태·이슈·첨부·점검·대조 ───────────────────────────────
// 서버가 필드를 빼도(0인 집계 키·첫 스냅샷 전 progress·DC가 아닌 throttle) 화면이 깨지지 않게 하나씩 접는다.
// 커서(nextAfter)는 숫자로 오지만 화면에는 불투명한 문자열로 넘긴다.

type Num = number | null | undefined;
const num = (v: Num): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: Num): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const cursor = (v: number | string | null | undefined): string | null =>
  v === null || v === undefined ? null : String(v);
const idOrNull = (v: number | string | null | undefined): string | null =>
  v === null || v === undefined ? null : String(v);

export interface MigrationTrackCountsDto {
  total?: number | null;
  byStatus?: Record<string, number> | null;
  byStage?: Record<string, number> | null;
  bytesTotal?: number | null;
  bytesDone?: number | null;
}

function mapTrack(dto: MigrationTrackCountsDto | null | undefined): MigrationTrackCounts {
  return {
    total: num(dto?.total),
    byStatus: dto?.byStatus ?? {},
    byStage: dto?.byStage ?? {},
    bytesTotal: num(dto?.bytesTotal),
    bytesDone: num(dto?.bytesDone),
  };
}

/** `GET /{id}/status`. 모양은 계약 §E-1.3 — 느슨하게 받고 빠진 곳은 기본값으로 접는다. */
export interface MigrationJobStatusDto {
  id: number;
  provider: MigrationProvider;
  status: MigrationJobStatus;
  pausedReason?: MigrationJobStatusView["pausedReason"];
  discovery?: {
    state?: MigrationJobStatusView["discovery"]["state"] | null;
    error?: string | null;
    startedAt?: string | null;
    finishedAt?: string | null;
    discovered?: number | null;
  } | null;
  pages?: MigrationTrackCountsDto | null;
  blobs?: MigrationTrackCountsDto | null;
  progress?: {
    sampledAt?: string | null;
    itemsDone?: number | null;
    itemsTotal?: number | null;
    bytesDone?: number | null;
    bytesTotal?: number | null;
    itemsPerSecondShort?: number | null;
    itemsPerSecondLong?: number | null;
    bytesPerSecondShort?: number | null;
    bytesPerSecondLong?: number | null;
    etaSeconds?: number | null;
  } | null;
  throttle?: { sourceRef?: string | null; pausedUntil?: string | null; rateFactor?: number | null } | null;
  staging?: {
    usedBytes?: number | null;
    limitBytes?: number | null;
    freeBytes?: number | null;
    totalBytes?: number | null;
    acceptingBytes?: boolean | null;
  } | null;
  issues?: { errors?: number | null; warnings?: number | null; infos?: number | null } | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export function mapMigrationStatus(dto: MigrationJobStatusDto): MigrationJobStatusView {
  const p = dto.progress;
  const st = dto.staging;
  return {
    id: toClientId(dto.id),
    provider: dto.provider,
    status: dto.status,
    pausedReason: dto.pausedReason ?? null,
    discovery: {
      state: dto.discovery?.state ?? "IDLE",
      error: dto.discovery?.error ?? null,
      startedAt: dto.discovery?.startedAt ?? null,
      finishedAt: dto.discovery?.finishedAt ?? null,
      discovered: num(dto.discovery?.discovered),
    },
    pages: mapTrack(dto.pages),
    blobs: mapTrack(dto.blobs),
    progress: p
      ? {
          sampledAt: p.sampledAt ?? null,
          itemsDone: num(p.itemsDone),
          itemsTotal: num(p.itemsTotal),
          bytesDone: num(p.bytesDone),
          bytesTotal: num(p.bytesTotal),
          itemsPerSecondShort: numOrNull(p.itemsPerSecondShort),
          itemsPerSecondLong: numOrNull(p.itemsPerSecondLong),
          bytesPerSecondShort: numOrNull(p.bytesPerSecondShort),
          bytesPerSecondLong: numOrNull(p.bytesPerSecondLong),
          etaSeconds: numOrNull(p.etaSeconds),
        }
      : null,
    throttle: dto.throttle
      ? {
          sourceRef: dto.throttle.sourceRef ?? "",
          pausedUntil: dto.throttle.pausedUntil ?? null,
          rateFactor: numOrNull(dto.throttle.rateFactor),
        }
      : null,
    staging: st
      ? {
          usedBytes: num(st.usedBytes),
          limitBytes: num(st.limitBytes),
          freeBytes: num(st.freeBytes),
          totalBytes: num(st.totalBytes),
          acceptingBytes: st.acceptingBytes ?? true,
        }
      : null,
    issues: {
      errors: num(dto.issues?.errors),
      warnings: num(dto.issues?.warnings),
      infos: num(dto.issues?.infos),
    },
    startedAt: dto.startedAt ?? null,
    completedAt: dto.completedAt ?? null,
  };
}

export interface MigrationIssuesDto {
  summary?: Array<{
    severity: MigrationIssueCount["severity"];
    code: string;
    rows?: number | null;
    occurrences?: number | null;
    overflow?: number | null;
    total?: number | null;
  }> | null;
  samples?: Array<{
    id: number;
    itemId?: number | null;
    severity: MigrationIssueSample["severity"];
    code: string;
    sourcePath?: string | null;
    occurrences?: number | null;
    createdAt?: string | null;
  }> | null;
  nextAfter?: number | string | null;
}

export function mapMigrationIssues(dto: MigrationIssuesDto): {
  summary: MigrationIssueCount[];
  samples: MigrationIssueSample[];
  nextAfter: string | null;
} {
  return {
    summary: (dto.summary ?? []).map((row) => ({
      severity: row.severity,
      code: row.code,
      rows: num(row.rows),
      occurrences: num(row.occurrences),
      overflow: num(row.overflow),
      // total이 없는 응답이면 표본 + 넘친 수로 센다.
      total: typeof row.total === "number" ? row.total : num(row.rows) + num(row.overflow),
    })),
    samples: (dto.samples ?? []).map((row) => ({
      id: toClientId(row.id),
      itemId: idOrNull(row.itemId),
      severity: row.severity,
      code: row.code,
      sourcePath: row.sourcePath ?? "",
      occurrences: num(row.occurrences),
      createdAt: row.createdAt ?? null,
    })),
    nextAfter: cursor(dto.nextAfter),
  };
}

export interface MigrationBlobDto {
  id: number;
  itemId: number;
  filename?: string | null;
  mediaType?: string | null;
  declaredSize?: number | null;
  transferredBytes?: number | null;
  stage?: string | null;
  status: MigrationItemStatus;
  retryCount?: number | null;
  nextAttemptAt?: string | null;
  targetAttachmentId?: number | string | null;
  lastErrorCode?: string | null;
}

export function mapMigrationBlob(dto: MigrationBlobDto): MigrationBlob {
  return {
    id: toClientId(dto.id),
    itemId: toClientId(dto.itemId),
    filename: dto.filename ?? "",
    mediaType: dto.mediaType ?? null,
    declaredSize: numOrNull(dto.declaredSize),
    transferredBytes: num(dto.transferredBytes),
    stage: dto.stage ?? "TRANSFER",
    status: dto.status,
    retryCount: num(dto.retryCount),
    nextAttemptAt: dto.nextAttemptAt ?? null,
    targetAttachmentId: idOrNull(dto.targetAttachmentId),
    lastErrorCode: dto.lastErrorCode ?? null,
  };
}

export interface MigrationPreflightDto {
  blocked?: boolean | null;
  checks?: Array<{ code: string; level: MigrationPreflightResult["checks"][number]["level"]; message?: string | null }> | null;
  fingerprint?: {
    provider?: string | null;
    format?: string | null;
    supported?: boolean | null;
    reason?: string | null;
    details?: Record<string, string | number | boolean | null> | null;
  } | null;
}

export function mapMigrationPreflight(dto: MigrationPreflightDto): MigrationPreflightResult {
  const checks = (dto.checks ?? []).map((c) => ({ code: c.code, level: c.level, message: c.message ?? "" }));
  const fp = dto.fingerprint;
  return {
    // blocked가 빠진 응답이어도 BLOCK 행이 하나라도 있으면 막는다 — 모르면 진행시키지 않는다.
    blocked: dto.blocked === true || checks.some((c) => c.level === "BLOCK"),
    checks,
    fingerprint: fp
      ? {
          provider: fp.provider ?? null,
          format: fp.format ?? "UNKNOWN",
          supported: fp.supported === true,
          reason: fp.reason ?? null,
          details: Object.fromEntries(
            Object.entries(fp.details ?? {})
              .filter(([, v]) => v !== null && v !== undefined)
              .map(([k, v]) => [k, String(v)]),
          ),
        }
      : null,
  };
}

export interface MigrationArchiveListDto {
  rootConfigured?: boolean | null;
  path?: string | null;
  entries?: Array<{
    name: string;
    path: string;
    type: "DIRECTORY" | "FILE";
    sizeBytes?: number | null;
    modifiedAt?: string | null;
  }> | null;
  truncated?: boolean | null;
}

export function mapMigrationArchives(dto: MigrationArchiveListDto): MigrationArchiveListing {
  return {
    rootConfigured: dto.rootConfigured !== false,
    path: dto.path ?? "",
    entries: (dto.entries ?? []).map((e) => ({
      name: e.name,
      path: e.path,
      type: e.type,
      sizeBytes: numOrNull(e.sizeBytes),
      modifiedAt: e.modifiedAt ?? null,
    })),
    truncated: dto.truncated === true,
  };
}

export interface MigrationReconciliationDto {
  status?: MigrationReconciliation["status"] | null;
  error?: string | null;
  generatedAt?: string | null;
  rows?: Array<{
    metric: MigrationReconciliation["rows"][number]["metric"];
    source?: number | null;
    ledgerDone?: number | null;
    ledgerDeadLetter?: number | null;
    ledgerSkipped?: number | null;
    wiki?: number | null;
    gap?: number | null;
  }> | null;
  gapCount?: number | null;
  explained?: boolean | null;
}

export function mapMigrationReconciliation(dto: MigrationReconciliationDto): MigrationReconciliation {
  const rows = (dto.rows ?? []).map((r) => ({
    metric: r.metric,
    source: num(r.source),
    ledgerDone: num(r.ledgerDone),
    ledgerDeadLetter: num(r.ledgerDeadLetter),
    ledgerSkipped: num(r.ledgerSkipped),
    wiki: numOrNull(r.wiki),
    gap: num(r.gap),
  }));
  const gapCount = typeof dto.gapCount === "number" ? dto.gapCount : rows.filter((r) => r.gap !== 0).length;
  return {
    // status가 없는 응답은 계산이 끝난 결과로 읽는다(동기 구현 호환).
    status: dto.status ?? "READY",
    error: dto.error ?? null,
    generatedAt: dto.generatedAt ?? null,
    rows,
    gapCount,
    explained: dto.explained ?? gapCount === 0,
  };
}

export interface MigrationRunDto {
  id: number;
  type: MigrationRun["type"];
  status: MigrationJobStatus;
  startedAt?: string | null;
  completedAt?: string | null;
  discovered?: number | null;
  changed?: number | null;
  deletedCandidates?: number | null;
}

export function mapMigrationRun(dto: MigrationRunDto): MigrationRun {
  return {
    id: toClientId(dto.id),
    type: dto.type,
    status: dto.status,
    startedAt: dto.startedAt ?? null,
    completedAt: dto.completedAt ?? null,
    discovered: num(dto.discovered),
    changed: num(dto.changed),
    deletedCandidates: num(dto.deletedCandidates),
  };
}

export interface MigrationDeleteCandidateDto {
  id: number;
  externalObjectId: string;
  title?: string | null;
  targetPageId?: number | string | null;
  status: MigrationDeleteCandidate["status"];
  detectedAt?: string | null;
}

export function mapMigrationDeleteCandidate(dto: MigrationDeleteCandidateDto): MigrationDeleteCandidate {
  return {
    id: toClientId(dto.id),
    externalObjectId: dto.externalObjectId,
    title: dto.title ?? null,
    targetPageId: idOrNull(dto.targetPageId),
    status: dto.status,
    detectedAt: dto.detectedAt ?? null,
  };
}

export { cursor as migrationCursor };

// ── ALM 이슈 카드(W3 스마트 링크) ──────────────────────────────────────────────
// 다른 제품(alm-backend)의 응답이라 모양을 믿지 않는다 — 키·제목이 없는 항목은 버리고(그 링크는
// 일반 링크로 남는다), 나머지 필드는 하나씩 좁힌다. 이름 하나가 비었다고 카드를 버리지 않는다.

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function idOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return str(value);
}

function mapAlmRegistryValue(raw: unknown): AlmRegistryValue | null {
  const r = raw as Record<string, unknown> | null | undefined;
  const id = str(r?.id);
  if (!id) return null;
  return { id, name: str(r?.name) ?? id, icon: str(r?.icon), color: str(r?.color) };
}

const ALM_STATUS_KINDS: readonly string[] = ["new", "active", "complete"];

export function mapAlmIssueCard(raw: unknown): AlmIssueCard | null {
  const dto = raw as Record<string, unknown> | null | undefined;
  const key = str(dto?.key)?.toUpperCase() ?? null;
  const title = str(dto?.title);
  const type = mapAlmRegistryValue(dto?.type);
  const status = mapAlmRegistryValue(dto?.status);
  if (!key || !title || !type || !status) return null;
  const kindRaw = (dto?.status as { kind?: unknown } | null)?.kind;
  const kind = typeof kindRaw === "string" && ALM_STATUS_KINDS.includes(kindRaw) ? (kindRaw as AlmStatusKind) : null;
  const assigneeRaw = dto?.assignee as Record<string, unknown> | null | undefined;
  const assigneeId = idOf(assigneeRaw?.id);
  const due = str(dto?.dueDate);
  return {
    key,
    projectId: idOf(dto?.projectId) ?? "",
    projectKey: str(dto?.projectKey) ?? key.slice(0, key.lastIndexOf("-")),
    title,
    type,
    status: { ...status, kind },
    priority: mapAlmRegistryValue(dto?.priority),
    assignee: assigneeId ? { id: assigneeId, displayName: str(assigneeRaw?.displayName) } : null,
    // 날짜만 쓴다 — 시각이 붙어 와도 잘라 낸다(브라우저 타임존에 따라 하루 흔들리지 않게).
    dueDate: due && /^\d{4}-\d{2}-\d{2}/.test(due) ? due.slice(0, 10) : null,
    resolved: dto?.resolved === true || kind === "complete",
    url: str(dto?.url) ?? `/alm/browse/${key}`,
  };
}
