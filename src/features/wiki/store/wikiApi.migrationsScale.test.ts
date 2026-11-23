import { afterEach, describe, expect, it, vi } from "vitest";
import * as client from "./apiClient";

/**
 * WIKI-2(2TB+) 어댑터를 계약(30_backend_contract.md §E-1)에 고정한다. 핵심은 세 가지다:
 * 비밀은 요청 본문에만, 목록은 키셋 커서로만, 서버가 빼먹은 필드(0인 집계 키·첫 스냅샷 전 progress)는
 * 화면이 깨지지 않는 기본값으로 접는다.
 */

function mockSeq(responses: Array<{ status: number; body: unknown; headers?: Record<string, string>; raw?: boolean }>) {
  const spy = vi.spyOn(client, "sharedApiFetch");
  for (const r of responses) {
    spy.mockResolvedValueOnce(
      new Response(r.raw ? (r.body as string) : JSON.stringify(r.body), {
        status: r.status,
        headers: { "Content-Type": r.raw ? "text/csv" : "application/json", ...(r.headers ?? {}) },
      }),
    );
  }
  return spy;
}
afterEach(() => vi.restoreAllMocks());

const bodyOf = (call: [string, RequestInit?]) => JSON.parse(call[1]!.body as string) as Record<string, unknown>;

const jobDto = (extra: Record<string, unknown> = {}) => ({
  id: 7,
  provider: "CONFLUENCE_ARCHIVE",
  sourceInstanceId: "wiki.example.com",
  targetSpaceId: 5,
  mode: "IMPORT",
  status: "PENDING",
  ...extra,
});

describe("wikiApi 이관 WIKI-2 — 점검·생성", () => {
  it("점검은 POST 본문에 원본을 싣고, blocked가 빠져도 BLOCK 행이 있으면 막는다", async () => {
    const spy = mockSeq([
      {
        status: 200,
        body: {
          checks: [
            { code: "STAGING_OK", level: "OK", message: "여유 412GB" },
            { code: "SOURCE_UNSUPPORTED", level: "BLOCK", message: "지원하지 않는 내보내기 포맷입니다" },
          ],
          fingerprint: { provider: "NOTION_EXPORT", format: "NOTION_MARKDOWN_EXPORT", supported: false, details: { sizeBytes: 10 } },
        },
      },
    ]);
    const { preflightMigrationSource } = await import("./wikiApi");

    const result = await preflightMigrationSource({
      provider: "NOTION_EXPORT",
      location: { kind: "MOUNT", path: " notion/a.zip ", parts: [{ path: "notion/a.zip", sizeBytes: 10 }] },
    });

    expect(spy.mock.calls[0][0]).toBe("/api/migration/sources/preflight");
    expect(bodyOf(spy.mock.calls[0])).toEqual({
      provider: "NOTION_EXPORT",
      location: { kind: "MOUNT", path: "notion/a.zip", uri: null, credentials: null, parts: [{ path: "notion/a.zip", sizeBytes: 10 }] },
    });
    expect(result.blocked).toBe(true);
    expect(result.fingerprint).toMatchObject({ format: "NOTION_MARKDOWN_EXPORT", supported: false, details: { sizeBytes: "10" } });
  });

  it("마운트 목록은 path를 쿼리로, rootConfigured:false를 그대로 읽는다", async () => {
    const spy = mockSeq([{ status: 200, body: { rootConfigured: false, path: "", entries: [], truncated: false } }]);
    const { listMigrationArchives } = await import("./wikiApi");

    const listing = await listMigrationArchives("confluence/2026");
    expect(spy.mock.calls[0][0]).toBe("/api/migration/sources/archives?path=confluence%2F2026");
    expect(listing.rootConfigured).toBe(false);
  });

  it("아카이브 잡 생성은 location·spaceMappings·options를 싣고 createSpace만이면 targetSpaceId를 뺀다", async () => {
    const spy = mockSeq([{ status: 201, body: jobDto({ options: { propagateDeletes: "TRASH" }, location: { kind: "MOUNT", path: "a.zip" } }) }]);
    const { createMigrationJob } = await import("./wikiApi");

    const job = await createMigrationJob({
      provider: "CONFLUENCE_ARCHIVE",
      mode: "IMPORT",
      sourceInstanceId: " wiki.example.com ",
      location: { kind: "S3", uri: "s3://b/k.zip", credentials: { accessKeyId: "AK", secretAccessKey: "SK" } },
      spaceMappings: [
        { sourceSpaceKey: "*", createSpace: { key: "ENG", name: "엔지니어링" } },
        { sourceSpaceKey: "OPS", targetSpaceId: "9" },
      ],
      options: { historyVersions: 10, propagateDeletes: "TRASH" },
    });

    const body = bodyOf(spy.mock.calls[0]);
    expect(body.targetSpaceId).toBeUndefined();
    expect(body.sourceInstanceId).toBe("wiki.example.com");
    expect(body.location).toEqual({
      kind: "S3",
      path: null,
      uri: "s3://b/k.zip",
      credentials: { accessKeyId: "AK", secretAccessKey: "SK" },
    });
    expect(body.spaceMappings).toEqual([
      { sourceSpaceKey: "*", createSpace: { key: "ENG", name: "엔지니어링" } },
      { sourceSpaceKey: "OPS", targetSpaceId: 9 },
    ]);
    // 응답에는 비밀이 없다 — 매퍼도 읽을 자리가 없다.
    expect(JSON.stringify(job)).not.toContain("SK");
    expect(job.options).toEqual({ propagateDeletes: "TRASH" });
    expect(job.location).toEqual({ kind: "MOUNT", path: "a.zip", uri: null });
  });

  it("상세의 source.location·credentialsForgotten을 끌어올리고, 주소 없는 원본은 DC 요약으로 만들지 않는다", async () => {
    mockSeq([
      {
        status: 200,
        body: jobDto({
          source: {
            baseUrl: null,
            spaceKey: null,
            discoveredCount: 3,
            location: { kind: "MOUNT", path: "confluence/site.zip", uri: null, parts: [] },
            hasCredentials: false,
            credentialsForgotten: true,
          },
          options: { historyVersions: 10, propagateDeletes: "REPORT" },
        }),
      },
    ]);
    const { getMigrationJob } = await import("./wikiApi");

    const job = await getMigrationJob("7");
    expect(job.source).toBeNull();
    expect(job.location).toEqual({ kind: "MOUNT", path: "confluence/site.zip", uri: null });
    expect(job.credentialsForgotten).toBe(true);
    expect(job.options?.propagateDeletes).toBe("REPORT");
  });

  it("발견은 202 + state RUNNING을 그대로 읽는다(비동기)", async () => {
    mockSeq([{ status: 202, body: { discovered: 1200, enqueued: 0, skipped: 0, state: "RUNNING" } }]);
    const { discoverMigrationJob } = await import("./wikiApi");

    expect(await discoverMigrationJob("7")).toEqual({ discovered: 1200, enqueued: 0, skipped: 0, state: "RUNNING" });
  });
});

describe("wikiApi 이관 WIKI-2 — 상태·실행 조작", () => {
  it("상태는 GET /status, 빠진 progress·throttle·집계 키는 기본값으로 접는다", async () => {
    const spy = mockSeq([
      {
        status: 200,
        body: {
          id: 7,
          provider: "CONFLUENCE_DC",
          status: "RUNNING",
          pausedReason: "RATE_LIMIT",
          discovery: { state: "DONE", discovered: 300000 },
          pages: { total: 300000, byStatus: { COMPLETED: 120000 } },
          throttle: { sourceRef: "dc:https://wiki", pausedUntil: "2026-11-23T01:02:03Z", rateFactor: 0.5 },
        },
      },
    ]);
    const { getMigrationStatus } = await import("./wikiApi");

    const status = await getMigrationStatus("7");
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/status");
    expect(status.id).toBe("7");
    expect(status.progress).toBeNull();
    expect(status.blobs).toEqual({ total: 0, byStatus: {}, byStage: {}, bytesTotal: 0, bytesDone: 0 });
    expect(status.pages.byStatus.PENDING).toBeUndefined();
    expect(status.throttle).toEqual({ sourceRef: "dc:https://wiki", pausedUntil: "2026-11-23T01:02:03Z", rateFactor: 0.5 });
    expect(status.issues).toEqual({ errors: 0, warnings: 0, infos: 0 });
  });

  it("실행·일시정지·재개는 각 경로로 POST, 델타 거부 문구는 그대로 올라온다", async () => {
    const spy = mockSeq([
      { status: 200, body: jobDto({ status: "RUNNING" }) },
      { status: 200, body: jobDto({ status: "PAUSED" }) },
      { status: 200, body: jobDto({ status: "RUNNING" }) },
      { status: 409, body: { error: "델타 실행은 아직 지원하지 않습니다" } },
    ]);
    const { pauseMigrationJob, resumeMigrationJob, startMigrationRun } = await import("./wikiApi");

    await startMigrationRun("7", "FULL");
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/runs");
    expect(bodyOf(spy.mock.calls[0])).toEqual({ type: "FULL" });
    expect((await pauseMigrationJob("7")).status).toBe("PAUSED");
    expect(spy.mock.calls[1][0]).toBe("/api/migration/7/pause");
    await resumeMigrationJob("7");
    expect(spy.mock.calls[2][0]).toBe("/api/migration/7/resume");
    await expect(startMigrationRun("7", "DELTA")).rejects.toThrow("델타 실행은 아직 지원하지 않습니다");
  });
});

describe("wikiApi 이관 WIKI-2 — 키셋 목록", () => {
  it("항목 키셋은 after·limit·code를 보내고 page를 빼며 nextAfter를 문자열로 읽는다", async () => {
    const spy = mockSeq([
      {
        status: 200,
        body: {
          items: [{ id: 55, jobId: 7, externalObjectId: "p1", stage: "EXTRACT", status: "DEAD_LETTER", lastErrorCode: "DC_NOT_FOUND" }],
          page: -1,
          size: 50,
          total: -1,
          nextAfter: 55,
        },
      },
      { status: 200, body: { items: [], page: -1, size: 50, total: 0, nextAfter: null } },
    ]);
    const { listMigrationItems } = await import("./wikiApi");

    const first = await listMigrationItems("7", { status: "DEAD_LETTER", code: "DC_NOT_FOUND", after: "0", limit: 50, page: 3 });
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/items?status=DEAD_LETTER&code=DC_NOT_FOUND&after=0&limit=50");
    expect(first.nextAfter).toBe("55");
    expect(first.total).toBe(-1);
    const last = await listMigrationItems("7", { after: "55" });
    expect(last.nextAfter).toBeNull();
  });

  it("이슈는 집계 + 표본 키셋, total이 없으면 rows + overflow", async () => {
    const spy = mockSeq([
      {
        status: 200,
        body: {
          summary: [{ severity: "WARNING", code: "AUTHOR_UNMAPPED", rows: 1000, occurrences: 1040, overflow: 248000 }],
          samples: [{ id: 1, itemId: 55, severity: "WARNING", code: "AUTHOR_UNMAPPED", sourcePath: "page:10001", occurrences: 1 }],
          nextAfter: 100,
        },
      },
    ]);
    const { listMigrationIssues } = await import("./wikiApi");

    const page = await listMigrationIssues("7", { code: "AUTHOR_UNMAPPED", after: "0", limit: 100 });
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/issues?code=AUTHOR_UNMAPPED&after=0&limit=100");
    expect(page.summary[0].total).toBe(249000);
    expect(page.samples[0]).toMatchObject({ id: "1", itemId: "55", createdAt: null });
    expect(page.nextAfter).toBe("100");
  });

  it("첨부 원장은 커서가 없으면 after=0으로 키셋을 연다", async () => {
    const spy = mockSeq([{ status: 200, body: { items: [{ id: 3, itemId: 55, status: "COMPLETED", filename: "a.png" }], size: 50, total: 1, nextAfter: null } }]);
    const { listMigrationBlobs } = await import("./wikiApi");

    const page = await listMigrationBlobs("7");
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/blobs?after=0");
    expect(page.items[0]).toMatchObject({ id: "3", itemId: "55", stage: "TRANSFER", targetAttachmentId: null });
  });
});

describe("wikiApi 이관 WIKI-2 — 미확정 계약(W5·W6)", () => {
  it("재시도는 ids를 숫자로, 건너뛰기는 filter + reason을 싣는다", async () => {
    const spy = mockSeq([
      { status: 200, body: { affected: 2, jobStatus: "RUNNING" } },
      { status: 200, body: { affected: 300 } },
    ]);
    const { retryMigrationItems, skipMigrationItems } = await import("./wikiApi");

    expect(await retryMigrationItems("7", { ids: ["55", "56"] })).toEqual({ affected: 2, jobStatus: "RUNNING" });
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/items/retry");
    expect(bodyOf(spy.mock.calls[0])).toEqual({ ids: [55, 56] });
    await skipMigrationItems("7", { filter: { code: "DC_NOT_FOUND", status: "DEAD_LETTER" } }, "원본 삭제 확인");
    expect(bodyOf(spy.mock.calls[1])).toEqual({ filter: { code: "DC_NOT_FOUND", status: "DEAD_LETTER" }, reason: "원본 삭제 확인" });
  });

  it("대조 CSV는 Content-Disposition 파일 이름과 본문을 돌려준다", async () => {
    mockSeq([
      {
        status: 200,
        raw: true,
        body: "구분,원본\n페이지,12\n",
        headers: { "Content-Disposition": 'attachment; filename="job-7.csv"' },
      },
    ]);
    const { downloadMigrationReconciliationCsv } = await import("./wikiApi");

    expect(await downloadMigrationReconciliationCsv("7")).toEqual({ filename: "job-7.csv", content: "구분,원본\n페이지,12\n" });
  });

  it("자격증명 재입력은 PUT /source/credentials 본문으로만 비밀을 보낸다", async () => {
    const spy = vi.spyOn(client, "sharedApiFetch").mockResolvedValueOnce(new Response(null, { status: 204 }));
    const { updateMigrationCredentials } = await import("./wikiApi");

    await updateMigrationCredentials("7", "s3cr3t");
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/source/credentials");
    expect(spy.mock.calls[0][1]).toMatchObject({ method: "PUT" });
    expect(bodyOf(spy.mock.calls[0] as [string, RequestInit?])).toEqual({ secret: "s3cr3t" });
  });

  it("첨부 재시도는 ids를 숫자로·all·errorCode를 싣고, 202(백그라운드)는 accepted + estimated로 읽는다", async () => {
    const spy = mockSeq([
      { status: 200, body: { accepted: false, estimated: 2, affectedBlobs: 2, affectedItems: 1, jobStatus: "RUNNING" } },
      { status: 202, body: { accepted: true, estimated: 25000, affectedBlobs: 0, affectedItems: 0, jobStatus: "RUNNING" } },
      { status: 409, body: { error: "원본 자격증명을 파기한 작업입니다 — 먼저 원본 자격증명을 다시 넣으세요" } },
    ]);
    const { retryMigrationBlobs } = await import("./wikiApi");

    expect(await retryMigrationBlobs("7", { ids: ["3", "4"] })).toEqual({
      accepted: false,
      estimated: 2,
      affectedBlobs: 2,
      affectedItems: 1,
      jobStatus: "RUNNING",
    });
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/blobs/retry");
    expect(bodyOf(spy.mock.calls[0])).toEqual({ ids: [3, 4] });
    const big = await retryMigrationBlobs("7", { all: true, errorCode: "ATTACHMENT_UNEXPECTED_FAILURE" });
    expect(bodyOf(spy.mock.calls[1])).toEqual({ all: true, errorCode: "ATTACHMENT_UNEXPECTED_FAILURE" });
    expect(big).toMatchObject({ accepted: true, estimated: 25000 });
    await expect(retryMigrationBlobs("7", { all: true })).rejects.toThrow("원본 자격증명을 파기한 작업입니다");
  });

  it("대조 계산 중(RUNNING)은 그대로, refresh는 쿼리로 보낸다", async () => {
    const spy = mockSeq([{ status: 200, body: { status: "RUNNING", rows: [] } }]);
    const { getMigrationReconciliation } = await import("./wikiApi");

    const recon = await getMigrationReconciliation("7", { refresh: true });
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/reconciliation?refresh=true");
    expect(recon.status).toBe("RUNNING");
  });

  it("대조는 gapCount가 없으면 차이 행 수로 센다", async () => {
    mockSeq([
      {
        status: 200,
        body: { rows: [{ metric: "PAGES", source: 12, ledgerDone: 11, ledgerDeadLetter: 1, wiki: 11, gap: 0 }, { metric: "ATTACHMENTS", source: 6, wiki: 5, gap: 1 }] },
      },
    ]);
    const { getMigrationReconciliation } = await import("./wikiApi");

    const recon = await getMigrationReconciliation("7");
    expect(recon.status).toBe("READY"); // status 없는 응답은 끝난 결과로 읽는다
    expect(recon.gapCount).toBe(1);
    expect(recon.explained).toBe(false);
  });

  it("실행 이력이 아직 없는 서버(404)는 null — 빈 목록과 구분한다", async () => {
    mockSeq([{ status: 404, body: { error: "없음" } }]);
    const { listMigrationRuns } = await import("./wikiApi");

    expect(await listMigrationRuns("7")).toBeNull();
  });

  it("삭제 후보 승인은 all·confirmLargeDelete를 싣는다", async () => {
    const spy = mockSeq([
      { status: 200, body: { items: [], total: 4200, nextAfter: null, guardExceeded: true, guardThreshold: 1000 } },
      { status: 200, body: { approved: 4200, trashed: 4195, rejected: 5 } },
    ]);
    const { approveMigrationDeletes, listMigrationDeleteCandidates } = await import("./wikiApi");

    const page = await listMigrationDeleteCandidates("7");
    expect(spy.mock.calls[0][0]).toBe("/api/migration/7/delete-candidates?after=0");
    expect(page.guardExceeded).toBe(true);
    expect(await approveMigrationDeletes("7", { all: true, confirmLargeDelete: true })).toEqual({ approved: 4200, trashed: 4195, rejected: 5 });
    expect(bodyOf(spy.mock.calls[1])).toEqual({ all: true, confirmLargeDelete: true });
  });
});
