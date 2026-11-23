/**
 * 이관 화면 숫자 표기(WIKI-2). 2TB·300만 항목이 한 화면에 같이 뜨므로 단위를 맞춰 읽히게 한다.
 * 바이트는 1024 단위(KB·MB·GB·TB) — 운영 문서(스테이징 50GB 등)와 같은 말이다.
 */

const KO = "ko-KR";

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString(KO);
}

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0B";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits).replace(/\.0$/, "")}${UNITS[unit]}`;
}

/** 부호 있는 바이트 — 대조 차이는 음수(위키가 원본보다 많음)일 수 있다. 방향을 숨기지 않는다. */
export function formatSignedBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes === 0) return "0B";
  return bytes < 0 ? `−${formatBytes(-bytes)}` : formatBytes(bytes);
}

/** 0~100 정수. 분모가 0이면 0 — 아직 아무것도 모를 때 NaN%를 보이지 않는다. */
export function percent(done: number, total: number): number {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.floor((done / total) * 100));
}

export function formatItemsRate(perSecond: number | null): string {
  if (perSecond === null) return "—";
  if (perSecond === 0) return "초당 0개";
  return `초당 ${perSecond >= 10 ? formatCount(perSecond) : perSecond.toFixed(1)}개`;
}

export function formatBytesRate(perSecond: number | null): string {
  if (perSecond === null) return "—";
  return `${formatBytes(perSecond)}/s`;
}

/** 남은 시간 — 큰 두 단위만(일·시간, 시간·분, 분·초). */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return h > 0 ? `${d}일 ${h}시간` : `${d}일`;
  if (h > 0) return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
  if (m > 0) return sec > 0 && m < 10 ? `${m}분 ${sec}초` : `${m}분`;
  return `${sec}초`;
}

export function formatEta(seconds: number | null): string {
  return seconds === null ? "계산 중" : `약 ${formatDuration(seconds)}`;
}

/** 시각 표시 — 없거나 깨진 값은 "-"(Invalid Date 노출 금지). */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "-" : new Date(t).toLocaleString(KO);
}

/** 미래 시각까지 남은 초. 지났거나 없으면 0. */
export function secondsUntil(iso: string | null | undefined, now = Date.now()): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : Math.max(0, Math.ceil((t - now) / 1000));
}
