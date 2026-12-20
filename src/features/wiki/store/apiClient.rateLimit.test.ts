import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RATE_LIMIT_RETRY_CAP_MS,
  parseRetryAfter,
  sharedApiFetch,
  sharedAuthClient,
} from "./apiClient";
import { json } from "./api/http";

/**
 * 게이트웨이 레이트리밋(429 `{"error": 한국어}` + Retry-After) — 공용 통로 `sharedApiFetch`의 정책.
 * GET은 Retry-After만큼 1회 재시도(상한 10초), 쓰기는 재시도 없이 서버 문구를 그대로 던진다.
 */
function tooMany(retryAfter: string | null, message = "요청이 너무 많습니다. 3초 뒤 다시 시도하세요.") {
  return new Response(JSON.stringify({ error: message }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      ...(retryAfter === null ? {} : { "Retry-After": retryAfter }),
    },
  });
}
function ok(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("parseRetryAfter", () => {
  it("초 단위 정수와 HTTP 날짜를 밀리초로, 읽을 수 없으면 null", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter(" 0 ")).toBe(0);
    const now = Date.parse("2026-12-20T00:00:00Z");
    expect(parseRetryAfter("Sun, 20 Dec 2026 00:00:05 GMT", now)).toBe(5000);
    expect(parseRetryAfter("Sat, 19 Dec 2026 23:59:00 GMT", now)).toBe(0);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("")).toBeNull();
    expect(parseRetryAfter("곧")).toBeNull();
  });
});

describe("sharedApiFetch 429 처리", () => {
  it("GET은 Retry-After만큼 기다린 뒤 한 번 다시 묻는다", async () => {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(sharedAuthClient, "apiFetch")
      .mockResolvedValueOnce(tooMany("2"))
      .mockResolvedValueOnce(ok([1]));

    const pending = sharedApiFetch("/api/wiki/spaces");
    await vi.advanceTimersByTimeAsync(1999);
    expect(spy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const res = await pending;
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await res.json()).toEqual([1]);
  });

  it("재시도도 429면 더 묻지 않고 서버 문구를 그대로 던진다", async () => {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(sharedAuthClient, "apiFetch")
      .mockResolvedValueOnce(tooMany("1"))
      .mockResolvedValueOnce(tooMany("1", "위키 요청 한도를 넘었습니다."));

    const pending = sharedApiFetch("/api/wiki/spaces");
    await vi.advanceTimersByTimeAsync(1000);
    const res = await pending;
    expect(spy).toHaveBeenCalledTimes(2);
    await expect(json(res)).rejects.toThrow("위키 요청 한도를 넘었습니다.");
  });

  it("상한을 넘는 Retry-After·헤더 없음은 재시도하지 않는다", async () => {
    const spy = vi
      .spyOn(sharedAuthClient, "apiFetch")
      .mockResolvedValueOnce(tooMany(String(RATE_LIMIT_RETRY_CAP_MS / 1000 + 1)))
      .mockResolvedValueOnce(tooMany(null));

    expect((await sharedApiFetch("/api/wiki/spaces")).status).toBe(429);
    expect((await sharedApiFetch("/api/wiki/spaces")).status).toBe(429);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("쓰기(POST·PUT·DELETE)는 재시도하지 않고 서버 한국어 문구를 안내한다", async () => {
    const spy = vi.spyOn(sharedAuthClient, "apiFetch").mockImplementation(async () => tooMany("1"));
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const res = await sharedApiFetch("/api/wiki/pages/3", { method });
      await expect(json(res)).rejects.toThrow("요청이 너무 많습니다. 3초 뒤 다시 시도하세요.");
    }
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it("서버 문구가 없으면 기본 한국어 안내", async () => {
    vi.spyOn(sharedAuthClient, "apiFetch").mockResolvedValueOnce(new Response(null, { status: 429 }));
    const res = await sharedApiFetch("/api/wiki/pages/3", { method: "POST" });
    await expect(json(res)).rejects.toThrow("요청이 너무 많습니다. 잠시 후 다시 시도하세요.");
  });

  it("기다리는 중 취소되면 다시 묻지 않는다", async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(sharedAuthClient, "apiFetch").mockResolvedValue(tooMany("5"));
    const controller = new AbortController();
    const pending = sharedApiFetch("/api/wiki/spaces", { signal: controller.signal });
    const assertion = expect(pending).rejects.toBeDefined();
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await assertion;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
