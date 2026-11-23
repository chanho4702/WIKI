import { describe, expect, it } from "vitest";
import { formatBytes, formatDateTime, formatSignedBytes, formatDuration, formatEta, percent, secondsUntil } from "./migrationFormat";

describe("이관 숫자 표기", () => {
  it("바이트는 1024 단위로 줄인다", () => {
    expect(formatBytes(0)).toBe("0B");
    expect(formatBytes(1536)).toBe("1.5KB");
    expect(formatBytes(53_687_091_200)).toBe("50GB");
    expect(formatBytes(1_950_000_000_000)).toBe("1.8TB");
  });

  /** 대조 차이는 음수(위키가 원본보다 많음)일 수 있다 — 0B로 접으면 방향과 크기가 사라진다(Codex 68 P2). */
  it("부호 있는 바이트는 음수를 −로 보인다", () => {
    expect(formatSignedBytes(-1_288_490_189)).toBe("−1.2GB");
    expect(formatSignedBytes(35_840)).toBe("35KB");
    expect(formatSignedBytes(0)).toBe("0B");
  });

  it("진행률은 분모 0이면 0이고 100을 넘지 않는다", () => {
    expect(percent(5, 0)).toBe(0);
    expect(percent(11, 12)).toBe(91);
    expect(percent(13, 12)).toBe(100);
  });

  it("남은 시간은 큰 두 단위만 보인다", () => {
    expect(formatDuration(45)).toBe("45초");
    expect(formatDuration(125)).toBe("2분 5초");
    expect(formatDuration(25_100)).toBe("6시간 58분");
    expect(formatDuration(3 * 86400 + 7200)).toBe("3일 2시간");
    expect(formatEta(null)).toBe("계산 중");
  });

  it("깨진 시각은 Invalid Date 대신 -", () => {
    expect(formatDateTime("")).toBe("-");
    expect(formatDateTime("not-a-date")).toBe("-");
    expect(secondsUntil("2026-01-01T00:00:45Z", Date.parse("2026-01-01T00:00:00Z"))).toBe(45);
    expect(secondsUntil(null)).toBe(0);
  });
});
