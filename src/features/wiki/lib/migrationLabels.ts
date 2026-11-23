import type {
  MigrationIssueSeverity,
  MigrationItemStatus,
  MigrationJobStatus,
  MigrationMode,
  MigrationProvider,
  MigrationStage,
} from "../store/types";

/**
 * 마이그레이션 열거값의 한국어 표기(M1 → WIKI-2).
 *
 * 스토어는 백엔드 enum 이름(`DEAD_LETTER`·`MEDIA_COPY`)을 그대로 들고 다닌다 — 값을 화면용으로
 * 바꿔 저장하면 백엔드가 값을 하나 더할 때 두 곳이 조용히 갈린다. 번역은 **표시 직전 한 곳**에서만
 * 한다. 모르는 값이 오면 원문을 그대로 보여준다(빈칸이면 무슨 일이 났는지 알 수 없다).
 * 값은 아이콘 + 텍스트로 보인다 — 아이콘 짝은 `components/migration/MigrationValue.tsx`.
 */

const JOB_STATUS: Record<MigrationJobStatus, string> = {
  PENDING: "대기",
  RUNNING: "진행 중",
  PAUSED: "일시정지",
  COMPLETED: "완료",
  COMPLETED_WITH_WARNINGS: "경고와 함께 완료",
  FAILED: "실패",
  CANCELLED: "취소됨",
};

const ITEM_STATUS: Record<MigrationItemStatus, string> = {
  PENDING: "대기",
  RUNNING: "진행 중",
  RETRY_WAIT: "재시도 대기",
  DEFERRED: "보류",
  COMPLETED: "완료",
  DEAD_LETTER: "데드레터",
  SKIPPED: "건너뜀",
};

const STAGE: Record<MigrationStage, string> = {
  EXTRACT: "추출",
  NORMALIZE: "정규화",
  MEDIA_COPY: "첨부 복사",
  RESOLVE: "페이지 작성",
  WRITE: "문서 쓰기",
  ATTACH_WAIT: "첨부 대기",
  FINALIZE: "마무리",
  VERIFY: "검증",
  TRANSFER: "첨부 전송",
  DONE: "완료",
};

const MODE: Record<MigrationMode, string> = {
  DRY_RUN: "시험 실행",
  IMPORT: "실제 이관",
};

const SEVERITY: Record<MigrationIssueSeverity, string> = {
  ERROR: "오류",
  WARNING: "경고",
  INFO: "안내",
};

/** 심각도 정렬 순서 — 오류가 먼저다. 알 수 없는 값은 맨 뒤. */
const SEVERITY_RANK: Record<string, number> = { ERROR: 0, WARNING: 1, INFO: 2 };

export function jobStatusLabel(value: string): string {
  return JOB_STATUS[value as MigrationJobStatus] ?? value;
}

export function itemStatusLabel(value: string): string {
  return ITEM_STATUS[value as MigrationItemStatus] ?? value;
}

export function stageLabel(value: string): string {
  return STAGE[value as MigrationStage] ?? value;
}

export function modeLabel(value: string): string {
  return MODE[value as MigrationMode] ?? value;
}

export function severityLabel(value: string): string {
  return SEVERITY[value as MigrationIssueSeverity] ?? value;
}

export function severityRank(value: string): number {
  return SEVERITY_RANK[value] ?? 9;
}

export type Appearance = "neutral" | "info" | "success" | "warning" | "danger";

/** 잡 상태 → Lozenge 색. 실패·취소는 같은 "끝났고 결과가 없다"가 아니라 서로 다른 사건이다. */
export function jobStatusAppearance(value: string): Appearance {
  switch (value) {
    case "RUNNING":
      return "info";
    case "COMPLETED":
      return "success";
    case "COMPLETED_WITH_WARNINGS":
    case "PAUSED":
    case "CANCELLED":
      return "warning";
    case "FAILED":
      return "danger";
    default:
      return "neutral";
  }
}

export function itemStatusAppearance(value: string): Appearance {
  switch (value) {
    case "COMPLETED":
      return "success";
    case "RUNNING":
      return "info";
    case "DEAD_LETTER":
      return "danger";
    case "RETRY_WAIT":
    case "DEFERRED":
    case "SKIPPED":
      return "warning";
    default:
      return "neutral";
  }
}

export function severityAppearance(value: string): Appearance {
  return value === "ERROR" ? "danger" : value === "WARNING" ? "warning" : "neutral";
}

/** 끝난 잡 — 다시 시작하지 않고 델타·대조·링크 정리만 한다. */
export function isFinishedJob(status: string): boolean {
  return status === "COMPLETED" || status === "COMPLETED_WITH_WARNINGS" || status === "FAILED";
}

// ── WIKI-2 원본 종류·점검·일시 상태 ────────────────────────────

/**
 * 화면의 원본 종류 5개 → 서버 공급자 4개. 컨플 XML 백업과 Cloud 백업 zip은 같은 CONFLUENCE_ARCHIVE다(파서가
 * 같다) — 화면에서 나누는 이유는 안내(Cloud는 best-effort·accountId 대조)와 기본 폴더가 달라서다.
 */
export type MigrationSourceKind =
  | "CONFLUENCE_DC"
  | "CONFLUENCE_XML"
  | "CONFLUENCE_CLOUD_BACKUP"
  | "NOTION_EXPORT"
  | "NOTION_API";

export const SOURCE_KINDS: MigrationSourceKind[] = [
  "CONFLUENCE_DC",
  "CONFLUENCE_XML",
  "CONFLUENCE_CLOUD_BACKUP",
  "NOTION_EXPORT",
  "NOTION_API",
];

export function providerOfKind(kind: MigrationSourceKind): MigrationProvider {
  switch (kind) {
    case "CONFLUENCE_DC":
      return "CONFLUENCE_DC";
    case "CONFLUENCE_XML":
    case "CONFLUENCE_CLOUD_BACKUP":
      return "CONFLUENCE_ARCHIVE";
    case "NOTION_EXPORT":
      return "NOTION_EXPORT";
    case "NOTION_API":
      return "NOTION";
  }
}

const SOURCE_KIND: Record<MigrationSourceKind, { label: string; description: string }> = {
  CONFLUENCE_DC: {
    label: "컨플루언스 Data Center REST",
    description: "운영 중인 서버에 접속합니다. 30만 페이지 이하이거나 델타(변경분)에 알맞습니다.",
  },
  CONFLUENCE_XML: {
    label: "컨플루언스 XML 백업",
    description: "사이트·스페이스 백업 zip(entities.xml)을 서버 경로나 S3에서 읽습니다. 대량 1차 이관의 주력입니다.",
  },
  CONFLUENCE_CLOUD_BACKUP: {
    label: "컨플루언스 Cloud 백업 zip",
    description: "Cloud 사이트 백업입니다. 같은 파서로 읽되 작성자는 accountId로 대조합니다(best-effort).",
  },
  NOTION_EXPORT: {
    label: "노션 HTML 내보내기",
    description: "워크스페이스 내보내기 zip(HTML, 여러 파트)을 읽습니다. Markdown 내보내기는 지원하지 않습니다.",
  },
  NOTION_API: {
    label: "노션 API",
    description: "통합 토큰으로 읽습니다. 초당 3회 제한이라 소규모·델타에 알맞습니다.",
  },
};

export function sourceKindLabel(kind: MigrationSourceKind): string {
  return SOURCE_KIND[kind].label;
}

export function sourceKindDescription(kind: MigrationSourceKind): string {
  return SOURCE_KIND[kind].description;
}

const PROVIDER: Record<MigrationProvider, string> = {
  CONFLUENCE_DC: "컨플루언스 DC REST",
  CONFLUENCE_ARCHIVE: "컨플루언스 백업",
  NOTION_EXPORT: "노션 내보내기",
  NOTION: "노션 API",
};

export function providerLabel(value: string): string {
  return PROVIDER[value as MigrationProvider] ?? value;
}

const PAUSED_REASON: Record<string, string> = {
  RATE_LIMIT: "원본 속도 제한",
  CAPACITY: "스테이징 용량 부족",
  ADMIN: "관리자 일시정지",
};

export function pausedReasonLabel(value: string): string {
  return PAUSED_REASON[value] ?? value;
}

const CHECK_LEVEL: Record<string, string> = { OK: "통과", INFO: "안내", WARN: "주의", BLOCK: "차단" };

export function checkLevelLabel(value: string): string {
  return CHECK_LEVEL[value] ?? value;
}

export function checkLevelAppearance(value: string): Appearance {
  return value === "OK" ? "success" : value === "WARN" ? "warning" : value === "BLOCK" ? "danger" : "neutral";
}

/** 점검 코드 → 무엇을 봤는가. 결과 문장은 서버 메시지가 말한다. */
const CHECK_SUBJECT: Array<[RegExp, string]> = [
  [/^STAGING_/, "스테이징 볼륨"],
  [/^WIKI_STORAGE_|^WIKI_UNAVAILABLE$/, "위키 저장소"],
  [/^HISTORY_/, "이력 판 수"],
  [/^SECRET_KEY_/, "비밀 키"],
  [/^SOURCE_/, "원본"],
];

export function checkSubjectLabel(code: string): string {
  return CHECK_SUBJECT.find(([re]) => re.test(code))?.[1] ?? code;
}

const DISCOVERY: Record<string, string> = {
  IDLE: "아직 확인 안 함",
  RUNNING: "확인 중",
  DONE: "확인 끝",
  FAILED: "확인 실패",
};

export function discoveryLabel(value: string): string {
  return DISCOVERY[value] ?? value;
}

const FORMAT: Record<string, string> = {
  CONFLUENCE_XML_EXPORT: "컨플루언스 XML 백업",
  NOTION_HTML_EXPORT: "노션 HTML 내보내기",
  NOTION_MARKDOWN_EXPORT: "노션 Markdown 내보내기(지원 안 함)",
  NOT_ZIP: "zip 파일이 아님",
  DIRECTORY: "디렉터리",
  MISSING: "없음",
  UNREADABLE: "읽을 수 없음",
  UNKNOWN: "알 수 없음",
};

const DETAIL_KEY: Record<string, string> = {
  exportType: "백업 범위",
  source: "출처",
  buildNumber: "빌드 번호",
  cloud: "Cloud 백업",
  sizeBytes: "크기",
  scannedEntries: "읽은 항목 수",
};

const DETAIL_VALUE: Record<string, string> = {
  all: "사이트 전체",
  site: "사이트 전체",
  space: "스페이스",
  server: "Data Center·Server",
  cloud: "Cloud",
  true: "예",
  false: "아니오",
};

/** 판별 세부 키·값 표기. 모르는 키·값은 원문 그대로. */
export function fingerprintDetailLabel(key: string): string {
  return DETAIL_KEY[key] ?? key;
}

export function fingerprintDetailValue(key: string, value: string): string {
  if (key === "sizeBytes" || key === "buildNumber" || key === "scannedEntries") return value;
  return DETAIL_VALUE[value] ?? value;
}

export function fingerprintFormatLabel(value: string): string {
  return FORMAT[value] ?? value;
}

const RUN_TYPE: Record<string, string> = { FULL: "전체", DELTA: "델타(변경분)" };

export function runTypeLabel(value: string): string {
  return RUN_TYPE[value] ?? value;
}

const DELETE_STATUS: Record<string, string> = {
  PENDING: "승인 대기",
  APPROVED: "승인됨",
  TRASHED: "휴지통으로 보냄",
  REJECTED: "위키가 거부",
  RESTORED: "되살림",
};

export function deleteStatusLabel(value: string): string {
  return DELETE_STATUS[value] ?? value;
}

const METRIC: Record<string, string> = { PAGES: "페이지", ATTACHMENTS: "첨부", BYTES: "바이트" };

export function metricLabel(value: string): string {
  return METRIC[value] ?? value;
}

/**
 * 손실 보고서 코드의 한국어 설명.
 *
 * 코드 자체(`ATTACHMENT_TOO_LARGE`)는 표에 그대로 남긴다 — 백엔드 로그·문서와 같은 말로 검색해야
 * 원인을 찾을 수 있기 때문이다. 이 함수는 그 옆에 붙는 "무슨 뜻인가" 한 줄이다. 모르는 코드는
 * 빈칸으로 둔다(원문이 이미 옆 칸에 있다).
 */
const ISSUE_CODE: Record<string, string> = {
  // 변환 손실 — 우리 문법에 자리가 없어 떼어낸 것들
  MACRO_OPAQUE: "원본 매크로를 옮기지 못해 안내 문구로 남겼습니다",
  MARK_DROPPED: "우리 문법에 없는 서식(밑줄·팔레트 밖 색)을 뗐습니다",
  TABLE_SPAN_DROPPED: "표의 병합 셀을 펴지 못해 평범한 셀로 눕혔습니다",
  MEDIA_UNRESOLVED: "가리키는 파일을 찾지 못한 이미지·첨부입니다",
  TITLE_TRUNCATED: "제목이 255자를 넘어 잘랐습니다",

  // 첨부(M2)
  ATTACHMENT_PLANNED: "시험 실행이라 받지 않았습니다 — 실제 이관에서 옮깁니다",
  ATTACHMENT_TOO_LARGE: "파일이 크기 상한을 넘어 옮기지 않았습니다",
  ATTACHMENT_NOT_COPIED: "첨부 본체를 옮기지 못했습니다",
  ATTACHMENT_REF_UNRESOLVED: "본문이 가리키는 파일의 첨부를 찾지 못해 참조를 그대로 두었습니다",

  // 링크(M2)
  LINK_EXTERNAL_SPACE: "다른 스페이스로 가는 링크라 원본 주소로 남겼습니다",
  LINK_ANCHOR_DROPPED: "위키링크에는 앵커를 실을 수 없어 문서 첫머리로 갑니다",
  LINK_UNRESOLVED: "가리키는 문서를 찾지 못해 원본 주소로 되돌렸습니다",
  LINK_AMBIGUOUS: "같은 제목의 문서가 여럿이라 어느 것인지 정하지 못했습니다",
  ANCHOR_DROPPED: "대상 문서에 맞는 헤딩이 없어 앵커만 뗐습니다",

  // 제한·작성자
  RESTRICTION_PRINCIPAL_UNMAPPED: "원본 제한의 사용자·그룹을 대조하지 못해 요청자만 볼 수 있게 닫았습니다",
  AUTHOR_UNMAPPED: "원본 작성자를 우리 계정과 대조하지 못해 원본 이름으로 표시합니다",

  // 댓글·이력(M3)
  INLINE_COMMENT_DEMOTED: "본문 구간에 붙은 댓글이라 페이지 댓글로 내리고 원문을 인용했습니다",
  COMMENT_NOT_MIGRATED: "댓글 본문을 옮기지 못해 그 댓글만 건너뛰었습니다",
  COMMENT_REPLY_FLATTENED: "답글의 답글이라 최상위 답글로 폈습니다(중첩은 1단까지입니다)",
  HISTORY_VERSION_SKIPPED: "지난 버전 하나를 옮기지 못해 이력에서 빠졌습니다",

  // 원본 상태
  SOURCE_VERSION_DRIFT: "발견한 뒤 원본이 수정돼 최신본을 옮겼습니다",
  PARENT_NOT_FOUND: "상위 문서를 찾지 못해 최상단에 두었습니다",

  // 검증
  VERIFY_PAGE_MISSING: "옮긴 문서를 찾을 수 없습니다",
  VERIFY_TITLE_MISMATCH: "옮긴 문서의 제목이 원본과 다릅니다",
  VERIFY_BODY_EMPTY: "옮긴 문서의 본문이 비어 있습니다",
  VERIFY_LABEL_MISMATCH: "옮긴 문서의 라벨 수가 원본과 다릅니다",
  VERIFY_TYPE_MISMATCH: "블로그 글과 일반 문서가 뒤바뀌어 목록에서 보이지 않습니다",
  VERIFY_MARKDOWN_MISSING: "변환 결과가 남아 있지 않습니다",

  // 잡 단위 — 항목이 아니라 잡 전체에 매달리는 손실
  LINK_FIXUP_FAILED: "옮긴 뒤 문서 사이 링크를 고치지 못했습니다",

  // WIKI-2 — 원본·아카이브·노션·속도 제한·대조
  DC_NOT_FOUND: "원본에서 문서를 찾을 수 없습니다(지워졌거나 권한이 없습니다)",
  DC_THROTTLED: "원본이 속도를 제한해 잠시 미뤘습니다",
  DC_UNAVAILABLE: "원본 서버에 닿지 않아 잠시 미뤘습니다",
  WIKI_IMPORT_THROTTLED: "위키가 바빠 잠시 미뤘습니다",
  PARENT_PENDING: "상위 문서가 먼저 옮겨지길 기다립니다",
  ARCHIVE_ENTRY_MISSING: "백업 zip에 이 항목의 파일이 없습니다",
  ARCHIVE_NAME_ENCODING: "zip 안 파일 이름의 인코딩을 확정하지 못해 대체 이름을 썼습니다",
  NOTION_HTML_UNPARSED: "노션 HTML을 해석하지 못했습니다",
  NOTION_DB_FLATTENED: "노션 데이터베이스를 표와 속성 블록으로 펼쳤습니다",
  NOTION_FILE_EXPIRED: "노션 파일 주소가 만료돼 다시 받지 못했습니다",
  NOTION_SYNCED_BLOCK_COPIED: "동기화 블록을 정적 사본으로 옮겼습니다",
  ATTACHMENT_UNEXPECTED_FAILURE: "첨부를 옮기다 예상하지 못한 오류로 멈췄습니다",
  RECONCILIATION_GAP: "원본·원장·위키 수가 이슈로 설명되지 않게 어긋납니다",
  SOURCE_DELETED: "원본에서 사라진 문서입니다",
};

export function issueCodeLabel(value: string): string {
  return ISSUE_CODE[value] ?? "";
}
