// 이관(M1 컨플루언스 DC → WIKI-2 2TB+: 아카이브·노션) 도메인 타입.
// 계약 정본: _workspace/migration-2tb/30_backend_contract.md §E-1.

/**
 * 서버의 공급자 이름. `NOTION`은 노션 **API**다(요청은 `NOTION_API`도 받지만 응답은 `NOTION` — object map 키
 * 해시에 공급자 이름이 들어 있어 이름을 바꾸지 않는다). 컨플 XML 백업과 Cloud 백업 zip은 같은 `CONFLUENCE_ARCHIVE`다.
 */
export type MigrationProvider = "CONFLUENCE_DC" | "CONFLUENCE_ARCHIVE" | "NOTION_EXPORT" | "NOTION";

export type MigrationMode = "DRY_RUN" | "IMPORT";

export type MigrationJobStatus =
  | "PENDING"
  | "RUNNING"
  | "PAUSED"
  | "COMPLETED"
  | "COMPLETED_WITH_WARNINGS"
  | "FAILED"
  | "CANCELLED";

export type MigrationItemStatus =
  | "PENDING"
  | "RUNNING"
  | "RETRY_WAIT"
  | "DEFERRED"
  | "COMPLETED"
  | "DEAD_LETTER"
  | "SKIPPED";

export type MigrationStage =
  | "EXTRACT"
  | "NORMALIZE"
  | "MEDIA_COPY"
  | "RESOLVE"
  | "WRITE"
  | "ATTACH_WAIT"
  | "FINALIZE"
  | "VERIFY"
  | "TRANSFER"
  | "DONE";

export type MigrationIssueSeverity = "INFO" | "WARNING" | "ERROR";

/**
 * 원본 접속 정보 — **요청 본문으로만 오간다.**
 * 토큰은 응답 DTO에도, 목업 저장에도, 화면 상태에도 남기지 않는다(설계 §1.1 P8).
 */
export interface MigrationSourceInput {
  baseUrl: string;
  spaceKey: string;
  token: string;
}

/** 연결 확인 결과(M-01) — 잡을 만들기 전에 "이 주소·이 키가 맞는가"만 본다. */
export interface MigrationSourceProbe {
  spaceName: string;
  homepageId: string | null;
  /** 서버가 총 개수를 못 세면 null — 0건과 구분해야 한다. */
  pageCount: number | null;
}

/** 잡에 붙은 원본 요약. 토큰 자리는 아예 없다. */
export interface MigrationSourceSummary {
  baseUrl: string;
  spaceKey: string;
  spaceName: string | null;
  discoveredCount: number;
}

/**
 * 항목 집계. 키는 백엔드 enum 이름이지만 `Record<string, number>`로 둔다 —
 * 서버가 값을 더해도 화면이 깨지지 않아야 하고, 없는 키는 0으로 읽는다.
 */
export interface MigrationCounts {
  byStatus: Record<string, number>;
  byStage: Record<string, number>;
}

/** 관리자 잡 목록의 한 줄(GET /api/migration). */
export interface MigrationJobSummary {
  id: string;
  provider: MigrationProvider;
  targetSpaceId: string;
  mode: MigrationMode;
  status: MigrationJobStatus;
  createdAt: string | null;
  discoveredCount: number;
  sourceSpaceKey: string | null;
}

/** 잡 상세(GET /api/migration/{id}). */
export interface MigrationJob {
  id: string;
  provider: MigrationProvider;
  sourceInstanceId: string | null;
  targetSpaceId: string;
  mode: MigrationMode;
  status: MigrationJobStatus;
  itemCount: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string | null;
  /** provider가 CONFLUENCE_DC일 때만 채워진다. 구버전 응답 호환으로 null 허용. */
  source: MigrationSourceSummary | null;
  counts: MigrationCounts;
  /**
   * 어느 항목에도 매달리지 않은 손실(링크 정리 실패 등). 항목 표(`/items`)에도 손실 보고서에도
   * 나오지 않으므로 상세 화면이 직접 보여 준다. 대개 빈 목록이고, 구버전 응답에는 아예 없다.
   */
  jobIssues?: MigrationJobIssue[];
  /** 잡 옵션(WIKI-2). 서버가 주지 않으면 null — 화면은 "모름"으로 다룬다. */
  options?: MigrationJobOptions | null;
  /** 아카이브 원본 위치 요약(자격증명 없음). 서버는 `source.location`으로 싣는다 — 매퍼가 끌어올린다. */
  location?: { kind: "MOUNT" | "S3"; path: string | null; uri: string | null } | null;
  /** 잡이 끝나 원본 비밀을 파기했다 — 재시도·델타 전에 다시 넣어야 한다. */
  credentialsForgotten?: boolean;
}

/**
 * 잡 단위 손실 한 건. 항목 손실(`MigrationIssueSummary`)과 달리 code별로 묶지 않고 위치를
 * 그대로 들고 온다 — 링크 정리 실패는 "어느 문서가 안 고쳐졌나"가 곧 조치할 대상이다.
 */
export interface MigrationJobIssue {
  severity: MigrationIssueSeverity;
  code: string;
  /** `page:1042`·`job:12` 형태. */
  sourcePath: string;
  occurrences: number;
}

/**
 * 링크 정리 재실행 결과. 이미 정리된 문서에는 임시 링크가 없어 손대지 않으므로 다시 눌러도
 * 안전하고, 두 번째 실행의 touched가 0인 것이 곧 "고칠 것이 없다"는 뜻이다.
 */
export interface MigrationLinkFixupResult {
  touched: number;
  failed: number;
}

/** 발견 결과 — 재발견은 멱등이라 이미 있는 항목이 skipped로 센다. */
export interface MigrationDiscoverResult {
  discovered: number;
  enqueued: number;
  skipped: number;
}

export interface MigrationItem {
  id: string;
  jobId: string;
  externalObjectId: string;
  sourceVersion: string | null;
  stage: MigrationStage;
  status: MigrationItemStatus;
  retryCount: number;
  nextAttemptAt: string | null;
  targetPageId: string | null;
  lastErrorCode: string | null;
}

export interface MigrationItemPage {
  items: MigrationItem[];
  /** 키셋으로 읽으면 -1. */
  page: number;
  size: number;
  /** 집계값. `code`로 거르면 서버가 셀 수 없어 -1(모름)이다. */
  total: number;
  /** 다음 쪽 커서. null이면 끝 — 화면에 불투명한 문자열이다. 예전 page 방식 응답에는 없어 null. */
  nextAfter: string | null;
}

export interface MigrationItemFilter {
  status?: MigrationItemStatus;
  stage?: MigrationStage;
  /** 오류 코드(`lastErrorCode`)로 거른다. */
  code?: string;
  /**
   * 키셋 커서. 첫 쪽은 `"0"`, 이어서는 직전 응답의 `nextAfter`. 주면 page는 무시된다 — 수백만 항목에서
   * OFFSET 페이지는 뒤로 갈수록 느려진다(감사 S-13).
   */
  after?: string;
  /** 1~500, 기본 50. */
  limit?: number;
  /** 0부터. 예전 page 번호 방식(호환 — W-F 전환 뒤 서버에서 제거 예정). */
  page?: number;
}

/** 손실 한 줄 — 같은 code가 여러 항목·여러 위치에서 나오므로 위치 수와 총 발생 수를 함께 센다. */
export interface MigrationIssueSummary {
  severity: MigrationIssueSeverity;
  code: string;
  distinctPaths: number;
  occurrences: number;
  /**
   * 대표 위치 한 개(`attachment:설계도.png`·`macro:jira` 등). 어느 원본 조각이 문제였는지를
   * 알아야 사람이 판단할 수 있다. 서버가 안 주면 화면은 위치 수만 보여준다.
   */
  sampleSourcePath?: string | null;
}

/** 데드레터 한 줄 — 재실행 전에 사람이 판단해야 하므로 목록으로 노출한다. */
export interface MigrationDeadLetter {
  itemId: string;
  externalObjectId: string;
  stage: MigrationStage;
  lastErrorCode: string | null;
  retryCount: number;
  deadLetteredAt: string | null;
}

/** dry-run과 실제 import가 같은 형태로 내는 보고서. */
export interface MigrationReport {
  job: MigrationJob;
  itemsByStatus: Record<string, number>;
  itemsByStage: Record<string, number>;
  issues: MigrationIssueSummary[];
  deadLetters: MigrationDeadLetter[];
}

/** 목업 저장 형태 — 항목 목록에서 집계·보고서를 그때그때 파생한다(토큰 없음). */
export interface MigrationJobRecord {
  id: string;
  provider: MigrationProvider;
  sourceInstanceId: string | null;
  targetSpaceId: string;
  mode: MigrationMode;
  status: MigrationJobStatus;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  source: MigrationSourceSummary | null;
  items: MigrationItem[];
  /** 잡 단위 손실. 이 필드가 없던 저장분 호환으로 optional — 읽을 때 빈 배열로 본다. */
  jobIssues?: MigrationJobIssue[];
  /** WIKI-2 규모 시나리오 상태. 없으면 예전 저장분 — 읽을 때 SMALL로 보정한다. */
  scale?: MigrationScaleState;
}

// ── WIKI-2(2TB+) 확장 ─────────────────────────────────────────

/** 실행 중 일시 상태의 원인. PAUSED는 ADMIN, RUNNING 중에도 RATE_LIMIT·CAPACITY로 멈춰 있을 수 있다. */
export type MigrationPausedReason = "RATE_LIMIT" | "CAPACITY" | "ADMIN";

export type MigrationDiscoveryState = "IDLE" | "RUNNING" | "DONE" | "FAILED";

/** 마운트 경로(`MIGRATION_SOURCE_DIR` 아래 상대경로) 또는 S3 URI. 브라우저 업로드 칸은 없다(AC-F.2). */
export interface MigrationLocationInput {
  kind: "MOUNT" | "S3";
  path?: string;
  uri?: string;
  /** S3 자격증명 — 요청 본문으로만 나간다. 응답·목업 저장 어디에도 남지 않는다. */
  credentials?: { accessKeyId: string; secretAccessKey: string; region?: string; endpoint?: string } | null;
  /** 노션 멀티파트 내보내기의 파트들. */
  parts?: { path: string; sizeBytes?: number | null }[];
}

export interface MigrationNotionInput {
  /** 통합 토큰 — 요청 본문으로만. */
  token: string;
  rootPageIds?: string[];
}

/**
 * 스페이스 매핑 한 줄. `sourceSpaceKey`가 `"*"`면 "기본 대상"이다(원본 스페이스 키를 모르는 노션·아카이브의
 * 나머지 전부) — 계약 미확정, BE1에 제안한 값.
 */
export interface MigrationSpaceMapping {
  sourceSpaceKey: string;
  targetSpaceId?: string;
  createSpace?: { key: string; name: string };
}

export interface MigrationJobOptions {
  historyVersions?: number;
  attachmentVersions?: "LATEST" | "ALL";
  deferIndexing?: boolean;
  propagateDeletes?: "REPORT" | "TRASH";
  forgetCredentials?: boolean;
  /** 원본 초당 요청 예산. DC는 사이트 단위 공유, 노션 API는 3 이하. */
  sourceRateLimit?: number;
}

export interface MigrationCreateInput {
  provider: MigrationProvider;
  mode: MigrationMode;
  /** 기존 대상. "새로 만들기"만 있으면 비운다. */
  targetSpaceId?: string;
  /** 아카이브·노션은 필수 — 나중의 REST/API 델타와 같은 값이어야 object map이 이어진다. */
  sourceInstanceId?: string;
  source?: MigrationSourceInput;
  location?: MigrationLocationInput;
  notion?: MigrationNotionInput;
  spaceMappings?: MigrationSpaceMapping[];
  options?: MigrationJobOptions;
}

export type MigrationCheckLevel = "OK" | "INFO" | "WARN" | "BLOCK";

export interface MigrationPreflightCheck {
  code: string;
  level: MigrationCheckLevel;
  message: string;
}

/** 원본 판별 결과 — 모르는 원본은 일부만 옮기지 않고 시작 전에 막는다. */
export interface MigrationFingerprint {
  provider: string | null;
  /** `CONFLUENCE_XML_EXPORT`·`NOTION_HTML_EXPORT`·`NOTION_MARKDOWN_EXPORT`·`NOT_ZIP`… */
  format: string;
  supported: boolean;
  reason: string | null;
  details: Record<string, string>;
}

export interface MigrationPreflightInput {
  provider: MigrationProvider;
  source?: MigrationSourceInput;
  location?: MigrationLocationInput;
  notion?: MigrationNotionInput;
  expectedBytes?: number;
  historyVersions?: number;
}

export interface MigrationPreflightResult {
  blocked: boolean;
  checks: MigrationPreflightCheck[];
  fingerprint: MigrationFingerprint | null;
}

export interface MigrationArchiveEntry {
  name: string;
  /** 루트 기준 상대경로. */
  path: string;
  type: "DIRECTORY" | "FILE";
  sizeBytes: number | null;
  modifiedAt: string | null;
}

export interface MigrationArchiveListing {
  /** false면 서버에 원본 디렉터리(`MIGRATION_SOURCE_DIR`)가 설정되지 않았다. */
  rootConfigured: boolean;
  path: string;
  entries: MigrationArchiveEntry[];
  truncated: boolean;
}

/** 발견 시작 응답(202) — 비동기라 수는 "지금까지"다. 진행은 상태 폴링의 `discovery`. */
export interface MigrationDiscoverStart extends MigrationDiscoverResult {
  state: MigrationDiscoveryState;
}

/** 페이지·첨부 각각의 집계. 0인 키는 오지 않는다. */
export interface MigrationTrackCounts {
  total: number;
  byStatus: Record<string, number>;
  byStage: Record<string, number>;
  bytesTotal: number;
  bytesDone: number;
}

export interface MigrationProgress {
  sampledAt: string | null;
  itemsDone: number;
  itemsTotal: number;
  bytesDone: number;
  bytesTotal: number;
  itemsPerSecondShort: number | null;
  itemsPerSecondLong: number | null;
  bytesPerSecondShort: number | null;
  bytesPerSecondLong: number | null;
  /** 처리율을 모르면 null. */
  etaSeconds: number | null;
}

export interface MigrationThrottle {
  sourceRef: string;
  /** 미래면 원본이 속도를 제한 중이다. */
  pausedUntil: string | null;
  rateFactor: number | null;
}

export interface MigrationStaging {
  usedBytes: number;
  limitBytes: number;
  freeBytes: number;
  totalBytes: number;
  acceptingBytes: boolean;
}

/** `GET /{id}/status` — 상세 화면이 폴링하는 유일한 응답(가벼움). */
export interface MigrationJobStatusView {
  id: string;
  provider: MigrationProvider;
  status: MigrationJobStatus;
  pausedReason: MigrationPausedReason | null;
  discovery: {
    state: MigrationDiscoveryState;
    error: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    discovered: number;
  };
  pages: MigrationTrackCounts;
  blobs: MigrationTrackCounts;
  /** 실행 후 첫 스냅샷(1분) 전에는 null. */
  progress: MigrationProgress | null;
  /** DC 원본만. */
  throttle: MigrationThrottle | null;
  staging: MigrationStaging | null;
  issues: { errors: number; warnings: number; infos: number };
  startedAt: string | null;
  completedAt: string | null;
}

/** 이슈 집계 한 줄 — 표본은 (심각도, 코드)마다 상한까지만 저장되고 나머지는 overflow로만 센다. */
export interface MigrationIssueCount {
  severity: MigrationIssueSeverity;
  code: string;
  /** 저장된 표본 행 수. */
  rows: number;
  occurrences: number;
  overflow: number;
  /** 화면의 "건수". */
  total: number;
}

export interface MigrationIssueSample {
  id: string;
  itemId: string | null;
  severity: MigrationIssueSeverity;
  code: string;
  sourcePath: string;
  occurrences: number;
  createdAt: string | null;
}

export interface MigrationIssuesPage {
  summary: MigrationIssueCount[];
  samples: MigrationIssueSample[];
  nextAfter: string | null;
}

export interface MigrationIssueFilter {
  code?: string;
  after?: string;
  limit?: number;
}

export interface MigrationBlob {
  id: string;
  itemId: string;
  filename: string;
  mediaType: string | null;
  declaredSize: number | null;
  transferredBytes: number;
  stage: string;
  status: MigrationItemStatus;
  retryCount: number;
  nextAttemptAt: string | null;
  targetAttachmentId: string | null;
  lastErrorCode: string | null;
}

export interface MigrationBlobPage {
  items: MigrationBlob[];
  size: number;
  total: number;
  nextAfter: string | null;
}

export interface MigrationBlobFilter {
  status?: MigrationItemStatus;
  after?: string;
  limit?: number;
}

/** 재시도·건너뛰기 대상 — 고른 행(ids) 또는 조건(코드·상태 일괄) 중 하나. */
export interface MigrationItemSelection {
  ids?: string[];
  filter?: { code?: string; status?: MigrationItemStatus };
}

export interface MigrationReconciliationRow {
  metric: "PAGES" | "ATTACHMENTS" | "BYTES";
  /** 원본 인벤토리(발견 수·선언 바이트). */
  source: number;
  ledgerDone: number;
  ledgerDeadLetter: number;
  ledgerSkipped: number;
  /** 위키 실측(스페이스 stats). 시험 실행은 위키에 쓰지 않아 null. */
  wiki: number | null;
  /** 원본 − 위키 − (데드레터 + 건너뜀). 0이 아니면 이슈로 설명되지 않은 차이다. */
  gap: number;
}

/**
 * 대조는 서버가 비동기로 계산한다 — 처음 부르면 RUNNING(rows가 비었을 수 있다), 다시 부르면 READY.
 * CSV는 READY일 때만 받을 수 있다.
 */
export type MigrationReconciliationStatus = "RUNNING" | "READY" | "FAILED";

export interface MigrationReconciliation {
  status: MigrationReconciliationStatus;
  /** FAILED일 때 서버 문구. */
  error: string | null;
  generatedAt: string | null;
  rows: MigrationReconciliationRow[];
  /** 설명되지 않은 차이(RECONCILIATION_GAP) 수. */
  gapCount: number;
  explained: boolean;
}

/**
 * 첨부 재시도 결과(BE1 8031360). 대상이 10,000건을 넘으면 서버가 백그라운드로 돌리고(202 `accepted:true`) 수는
 * `estimated`만 준다 — 진행은 상태 폴링으로 본다.
 */
export interface MigrationBlobRetryResult {
  accepted: boolean;
  estimated: number;
  affectedBlobs: number;
  affectedItems: number;
  jobStatus: MigrationJobStatus | null;
}

/** 첨부 재시도 대상 — 고른 첨부(ids)·전체(all)·오류 코드. 함께 주면 교집합이다. */
export interface MigrationBlobRetrySelection {
  ids?: string[];
  all?: boolean;
  errorCode?: string;
}

/** 재시도·건너뛰기 결과 — 서버가 조작 뒤 잡 상태를 함께 준다(재시도는 끝난 잡을 RUNNING으로 다시 연다). */
export interface MigrationItemActionResult {
  affected: number;
  jobStatus: MigrationJobStatus | null;
}

export interface MigrationCsvFile {
  filename: string;
  content: string;
}

export type MigrationRunType = "FULL" | "DELTA";

export interface MigrationRun {
  id: string;
  type: MigrationRunType;
  status: MigrationJobStatus;
  startedAt: string | null;
  completedAt: string | null;
  discovered: number;
  /** 변경으로 판정돼 처리한 항목 수. */
  changed: number;
  /** 이 실행이 찾은 원본 삭제 후보 수(델타). */
  deletedCandidates: number;
}

/** RESTORED = 휴지통으로 보낸 뒤 원본에 다시 나타나 되살렸다. */
export type MigrationDeleteCandidateStatus = "PENDING" | "APPROVED" | "TRASHED" | "REJECTED" | "RESTORED";

/** 삭제 승인 결과 — 승인 수 중 실제로 휴지통에 간 수와 위키가 거부한 수(사람 문서·키 불일치 등). */
export interface MigrationDeleteApproveResult {
  approved: number;
  trashed: number;
  rejected: number;
}

/** 원본에서 사라진 문서 — 연속 두 번의 전체 스캔에서 모두 안 보여야 후보가 된다(D-07). */
export interface MigrationDeleteCandidate {
  id: string;
  externalObjectId: string;
  title: string | null;
  targetPageId: string | null;
  status: MigrationDeleteCandidateStatus;
  detectedAt: string | null;
}

export interface MigrationDeleteCandidatePage {
  items: MigrationDeleteCandidate[];
  total: number;
  nextAfter: string | null;
  /** 후보가 잡 문서의 2% 또는 1,000건을 넘으면 true — 관리자 확인 없이는 승인되지 않는다. */
  guardExceeded: boolean;
  guardThreshold: number;
}

export type MigrationScenario = "SMALL" | "SITE" | "NOTION_EXPORT" | "NOTION_API";

/** 목업 저장 — 수백만 항목을 저장하지 않고 시나리오 + 진행 틱으로 그때그때 파생한다. */
export interface MigrationScaleState {
  scenario: MigrationScenario;
  discoveryState: MigrationDiscoveryState;
  discoveryTicks: number;
  /** 처리한 페이지 순번 상한(1..n). */
  pagesDone: number;
  ticks: number;
  /** 진행 중인 델타 실행의 틱(델타가 아니면 0). */
  deltaTicks: number;
  /** 원본 속도 제한이 풀리는 시각(DC). */
  throttleUntil: string | null;
  /** 개별 조작한 항목(순번 → 상태). */
  overrides: Record<string, MigrationItemStatus>;
  /** 코드별 일괄 조작. upTo 순번까지의 그 코드 데드레터에 적용된다. */
  bulk: { code: string; status: MigrationItemStatus; upTo: number }[];
  runs: MigrationRun[];
  /** 마지막 델타가 찾은 삭제 후보 수. */
  deleteCandidates: number;
  deleteState: Record<string, MigrationDeleteCandidateStatus>;
  deleteAllState: MigrationDeleteCandidateStatus | null;
  /** 첨부 데드레터 개별 재시도(첨부 순번 → 상태). 예전 저장분에는 없다. */
  blobOverrides?: Record<string, MigrationItemStatus>;
  /** 첨부 데드레터 전체 재시도 — upTo 순번까지의 첨부 데드레터에 적용. */
  blobBulk?: { status: MigrationItemStatus; upTo: number } | null;
  /** 대조 계산 요청 횟수(0=아직, 1=RUNNING, 2 이상=READY). 다시 계산하면 1로. */
  reconRequests: number;
  /** 원본 비밀을 파기했다(목업은 forgetCredentials + 비밀이 있던 잡이 끝날 때). */
  credentialsForgotten: boolean;
  /** 잡이 만들어질 때 비밀이 있었나(값은 저장하지 않는다). */
  hadSecret: boolean;
  options: MigrationJobOptions;
  location: { kind: "MOUNT" | "S3"; path: string | null; uri: string | null } | null;
}
