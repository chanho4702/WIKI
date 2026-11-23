import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetForTest,
  approveMigrationDeletes,
  cancelMigrationJob,
  createMigrationJob,
  discoverMigrationJob,
  downloadMigrationReconciliationCsv,
  getMigrationJob,
  getMigrationReconciliation,
  getMigrationReport,
  getMigrationStatus,
  listMigrationArchives,
  listMigrationBlobs,
  listMigrationDeleteCandidates,
  listMigrationIssues,
  listMigrationItems,
  listMigrationJobs,
  listSpaces,
  listMigrationRuns,
  pauseMigrationJob,
  preflightMigrationSource,
  probeConfluenceDc,
  rerunMigrationLinkFixup,
  resumeMigrationJob,
  retryMigrationBlobs,
  retryMigrationItems,
  skipMigrationItems,
  startMigrationJob,
  startMigrationRun,
  updateMigrationCredentials,
} from "./wikiStore";
import { createSeedData } from "../../../mock/seed";
import type { MigrationItemPage } from "./types";

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
  localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
});

const SOURCE = { baseUrl: "https://confluence.example.com", spaceKey: "DOCS", token: "pat-secret" };

async function makeJob(mode: "DRY_RUN" | "IMPORT" = "IMPORT") {
  return createMigrationJob({ provider: "CONFLUENCE_DC", targetSpaceId: "sp1", mode, source: SOURCE });
}

/** 상태 폴링 n번 — 목업 진행은 이 호출만 당긴다. */
async function poll(id: string, n = 1) {
  let last = await getMigrationStatus(id);
  for (let i = 1; i < n; i += 1) last = await getMigrationStatus(id);
  return last;
}

/** 발견(비동기) → 첫 폴링에 끝남 → 시작. */
async function discoverAndStart(id: string) {
  await discoverMigrationJob(id);
  await poll(id);
  await startMigrationJob(id);
}

/**
 * SMALL(컨플 DC REST) 시나리오: 발견 12건, 폴링마다 3건. 시작 뒤 두 번째 폴링에서 원본이 속도를 제한해
 * 한 틱 쉰다(3 → 3). 5번째 폴링에 12건이 끝나고, 데드레터 1건이 남아 FAILED(누락)가 된다.
 */
async function runToEnd(id: string) {
  return poll(id, 5);
}

describe("이관 목업 — 원본 점검·생성", () => {
  it("연결 확인은 스페이스 이름과 페이지 수를 준다", async () => {
    const probe = await probeConfluenceDc(SOURCE);

    expect(probe.spaceName).toBe("제품 문서");
    expect(probe.pageCount).toBe(12);
  });

  it("주소·키·토큰이 비면 연결 확인이 거부한다", async () => {
    await expect(probeConfluenceDc({ ...SOURCE, baseUrl: "confluence.example.com" })).rejects.toThrow("http:// 또는 https://");
    await expect(probeConfluenceDc({ ...SOURCE, spaceKey: "  " })).rejects.toThrow("스페이스 키");
    await expect(probeConfluenceDc({ ...SOURCE, token: "" })).rejects.toThrow("접근 토큰");
  });

  /** 토큰이 저장에도 응답에도 남으면 안 된다 — 화면이 아니라 스토어가 지키는 계약이다. */
  it("잡을 만들어도 토큰·S3 비밀은 어디에도 남지 않는다", async () => {
    const job = await makeJob();
    const archive = await createMigrationJob({
      provider: "CONFLUENCE_ARCHIVE",
      mode: "IMPORT",
      targetSpaceId: "sp1",
      sourceInstanceId: "wiki.example.com",
      location: { kind: "S3", uri: "s3://b/k.zip", credentials: { accessKeyId: "AK", secretAccessKey: "s3-secret" } },
    });

    expect(JSON.stringify([job, archive])).not.toContain("pat-secret");
    expect(localStorage.getItem("wiki.v1")).not.toContain("pat-secret");
    expect(localStorage.getItem("wiki.v1")).not.toContain("s3-secret");
    expect(job.source).toMatchObject({ baseUrl: SOURCE.baseUrl, spaceKey: "DOCS", discoveredCount: 0 });
    expect(archive.location).toEqual({ kind: "S3", path: null, uri: "s3://b/k.zip" });
  });

  it("대상 스페이스가 없거나 아카이브 원본 식별자가 없으면 만들지 않는다", async () => {
    await expect(
      createMigrationJob({ provider: "CONFLUENCE_DC", targetSpaceId: "없는스페이스", mode: "DRY_RUN", source: SOURCE }),
    ).rejects.toThrow("대상 스페이스");
    await expect(
      createMigrationJob({
        provider: "CONFLUENCE_ARCHIVE",
        mode: "DRY_RUN",
        targetSpaceId: "sp1",
        location: { kind: "MOUNT", path: "confluence/site-backup-2026-11.zip" },
      }),
    ).rejects.toThrow("원본 식별자");
  });

  it("새 스페이스 만들기 매핑은 키 멱등으로 스페이스를 만들고 대상으로 삼는다", async () => {
    const job = await createMigrationJob({
      provider: "NOTION_EXPORT",
      mode: "IMPORT",
      sourceInstanceId: "ws-1",
      location: { kind: "MOUNT", path: "notion/Export-acme-Part-1.zip" },
      spaceMappings: [{ sourceSpaceKey: "*", createSpace: { key: "TEAM_A2", name: "노션" } }],
    });
    const again = await createMigrationJob({
      provider: "NOTION_EXPORT",
      mode: "IMPORT",
      sourceInstanceId: "ws-1",
      location: { kind: "MOUNT", path: "notion/Export-acme-Part-1.zip" },
      spaceMappings: [{ sourceSpaceKey: "*", createSpace: { key: "TEAM_A2", name: "노션" } }],
    });

    expect(job.targetSpaceId).not.toBe("sp1");
    expect(again.targetSpaceId).toBe(job.targetSpaceId);
    // 이관 키는 원본 그대로(대문자·숫자·밑줄) — 대소문자를 바꾸지 않는다
    expect((await listSpaces()).find((s) => s.id === job.targetSpaceId)?.key).toBe("TEAM_A2");
  });

  it("마운트 목록은 루트 밖을 거부한다", async () => {
    const root = await listMigrationArchives("");
    expect(root.entries.map((e) => e.name)).toEqual(["confluence", "notion"]);
    await expect(listMigrationArchives("../etc")).rejects.toThrow("허용된 원본 디렉터리 밖");
  });

  it("점검은 원본 판별로 막는다 — Markdown 내보내기·종류 불일치·Cloud 경고", async () => {
    const md = await preflightMigrationSource({
      provider: "NOTION_EXPORT",
      location: { kind: "MOUNT", path: "notion/markdown-export-2026-10.zip" },
    });
    expect(md.blocked).toBe(true);
    expect(md.fingerprint).toMatchObject({ format: "NOTION_MARKDOWN_EXPORT", supported: false });

    const mismatch = await preflightMigrationSource({
      provider: "CONFLUENCE_ARCHIVE",
      location: { kind: "MOUNT", path: "notion/Export-acme-Part-1.zip" },
    });
    expect(mismatch.checks.some((c) => c.code === "SOURCE_PROVIDER_MISMATCH" && c.level === "BLOCK")).toBe(true);

    const cloud = await preflightMigrationSource({
      provider: "CONFLUENCE_ARCHIVE",
      location: { kind: "MOUNT", path: "confluence/cloud-backup-2026-10.zip" },
    });
    expect(cloud.blocked).toBe(false);
    expect(cloud.checks.find((c) => c.code === "SOURCE_CLOUD_BACKUP")?.level).toBe("WARN");
    expect(cloud.checks.map((c) => c.code)).toEqual(expect.arrayContaining(["STAGING_OK", "WIKI_STORAGE_OK"]));
  });
});

describe("이관 목업 — 발견·진행 (SMALL)", () => {
  it("발견은 비동기다 — 즉시 RUNNING, 다음 폴링에 12건으로 끝나고 다시 눌러도 늘지 않는다", async () => {
    const job = await makeJob();

    expect(await discoverMigrationJob(job.id)).toEqual({ discovered: 0, enqueued: 0, skipped: 0, state: "RUNNING" });
    // 도는 중에는 시작할 수 없다(서버 409와 같은 문구)
    await expect(startMigrationJob(job.id)).rejects.toThrow("원본 발견이 아직 진행 중입니다");

    const status = await poll(job.id);
    expect(status.discovery).toMatchObject({ state: "DONE", discovered: 12 });
    expect((await getMigrationJob(job.id)).source?.spaceName).toBe("제품 문서");

    await discoverMigrationJob(job.id);
    expect((await poll(job.id)).discovery.discovered).toBe(12);
  });

  it("발견 없이 시작하면 거부한다", async () => {
    const job = await makeJob();

    await expect(startMigrationJob(job.id)).rejects.toThrow("발견된 항목이 없습니다");
  });

  it("상태 폴링마다 3건씩, 속도 제한 틱에는 쉬고, 데드레터가 남으면 FAILED로 끝난다", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);

    const first = await poll(job.id);
    expect(first.status).toBe("RUNNING");
    expect(first.pages.byStatus).toEqual({ COMPLETED: 3, PENDING: 9 });
    expect(first.progress).not.toBeNull();

    const throttled = await poll(job.id);
    expect(throttled.pausedReason).toBe("RATE_LIMIT");
    expect(throttled.throttle?.pausedUntil).not.toBeNull();
    expect(throttled.pages.byStatus.COMPLETED).toBe(3);

    expect((await poll(job.id)).pages.byStatus.COMPLETED).toBe(6);
    expect((await poll(job.id)).pages.byStatus.COMPLETED).toBe(9);

    const last = await poll(job.id);
    expect(last.status).toBe("FAILED");
    expect(last.pages.byStatus).toEqual({ COMPLETED: 11, DEAD_LETTER: 1 });
    expect(last.issues).toEqual({ errors: 1, warnings: 2, infos: 0 });
    expect(last.progress?.etaSeconds).toBeNull();
  });

  /** 상세·항목·이슈 조회가 진행을 당기면 한 화면이 서로 다른 시점을 본다. */
  it("상태 외의 조회는 진행을 당기지 않는다", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);
    await poll(job.id);

    await getMigrationJob(job.id);
    await getMigrationReport(job.id);
    await listMigrationItems(job.id, { after: "0" });
    await listMigrationIssues(job.id);

    expect((await getMigrationJob(job.id)).counts.byStatus.COMPLETED).toBe(3);
  });

  it("일시정지 중에는 나아가지 않고 재개하면 잇는다", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);
    await poll(job.id);

    expect((await pauseMigrationJob(job.id)).status).toBe("PAUSED");
    const paused = await poll(job.id, 3);
    expect(paused.pausedReason).toBe("ADMIN");
    expect(paused.pages.byStatus.COMPLETED).toBe(3);
    await expect(pauseMigrationJob(job.id)).rejects.toThrow("진행 중인 잡만");

    await resumeMigrationJob(job.id);
    await poll(job.id); // 속도 제한 틱
    expect((await poll(job.id)).pages.byStatus.COMPLETED).toBe(6);
  });

  /** 취소한 잡이 조회만으로 다시 굴러가면 취소가 취소가 아니다. */
  it("취소한 뒤에는 폴링해도 더 나아가지 않는다", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);
    await poll(job.id);

    expect((await cancelMigrationJob(job.id)).status).toBe("CANCELLED");
    const after = await poll(job.id, 3);
    expect(after.status).toBe("CANCELLED");
    expect(after.pages.byStatus.COMPLETED).toBe(3);
  });

  it("시험 실행은 페이지를 만들지 않는다", async () => {
    const dry = await makeJob("DRY_RUN");
    await discoverAndStart(dry.id);
    await runToEnd(dry.id);

    const items = await listMigrationItems(dry.id, { status: "COMPLETED", after: "0" });
    expect(items.total).toBe(11);
    expect(items.items.every((item) => item.targetPageId === null)).toBe(true);
    expect((await getMigrationJob(dry.id)).jobIssues).toEqual([]);

    const real = await makeJob("IMPORT");
    await discoverAndStart(real.id);
    await runToEnd(real.id);
    const imported = await listMigrationItems(real.id, { status: "COMPLETED", after: "0" });
    expect(imported.items.every((item) => item.targetPageId !== null)).toBe(true);
  });

  it("실제 이관이 끝나면 링크 정리 실패가 잡 이슈로 남고, 재실행하면 사라진다(다시 눌러도 안전)", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);
    await expect(rerunMigrationLinkFixup(job.id)).rejects.toThrow("RUNNING");
    expect((await getMigrationJob(job.id)).jobIssues).toEqual([]);

    await runToEnd(job.id);
    expect((await getMigrationJob(job.id)).jobIssues).toEqual([
      { severity: "ERROR", code: "LINK_FIXUP_FAILED", sourcePath: "page:1042", occurrences: 1 },
    ]);
    expect(await rerunMigrationLinkFixup(job.id)).toEqual({ touched: 1, failed: 0 });
    expect(await rerunMigrationLinkFixup(job.id)).toEqual({ touched: 0, failed: 0 });
  });

  it("호환 보고서는 경고 2종과 데드레터 1건을 낸다", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);
    await runToEnd(job.id);

    const report = await getMigrationReport(job.id);
    expect(report.issues.map((i) => i.code)).toEqual(["DC_NOT_FOUND", "ATTACHMENT_NOT_COPIED", "MACRO_OPAQUE"]);
    expect(report.issues.find((i) => i.code === "MACRO_OPAQUE")?.sampleSourcePath).toBe("macro:jira");
    expect(report.deadLetters).toEqual([expect.objectContaining({ externalObjectId: "100012", lastErrorCode: "DC_NOT_FOUND" })]);
  });

  it("잡 목록은 최신순이고 원본 키·발견 수를 함께 준다", async () => {
    const first = await makeJob("DRY_RUN");
    await discoverMigrationJob(first.id);
    await poll(first.id);
    await createMigrationJob({ provider: "CONFLUENCE_DC", targetSpaceId: "sp1", mode: "IMPORT", source: { ...SOURCE, spaceKey: "OPS" } });

    const jobs = await listMigrationJobs();
    expect(jobs!.map((j) => j.sourceSpaceKey)).toEqual(["OPS", "DOCS"]);
    expect(jobs!.find((j) => j.sourceSpaceKey === "DOCS")?.discoveredCount).toBe(12);
  });
});

describe("이관 목업 — 데드레터 재시도·건너뛰기(W5)", () => {
  /** 마감 규칙(BE1): 문서 데드레터가 없고 건너뜀·첨부 데드레터도 없으면 변환 경고만으로는 COMPLETED다. */
  it("데드레터를 재시도하면 끝난 잡이 다시 돌고, 다음 폴링에 풀려 완료가 된다", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);
    await runToEnd(job.id);

    const dead = await listMigrationItems(job.id, { status: "DEAD_LETTER", after: "0" });
    expect(dead.items.map((i) => i.externalObjectId)).toEqual(["100012"]);

    expect(await retryMigrationItems(job.id, { ids: [dead.items[0].id] })).toEqual({ affected: 1, jobStatus: "RUNNING" });
    expect((await getMigrationJob(job.id)).status).toBe("RUNNING");
    const done = await poll(job.id);
    expect(done.status).toBe("COMPLETED");
    expect(done.issues.warnings).toBe(2);
    expect(done.pages.byStatus).toEqual({ COMPLETED: 12 });
  });

  it("건너뛰기는 사유가 필요하고 코드 일괄로도 된다", async () => {
    const job = await makeJob();
    await discoverAndStart(job.id);
    await runToEnd(job.id);

    await expect(skipMigrationItems(job.id, { filter: { code: "DC_NOT_FOUND" } }, " ")).rejects.toThrow("사유");
    expect(await skipMigrationItems(job.id, { filter: { code: "DC_NOT_FOUND", status: "DEAD_LETTER" } }, "원본에서 지움")).toEqual({
      affected: 1,
      // 실패한 잡의 남은 데드레터를 모두 건너뛰면 바로 경고 완료가 된다
      jobStatus: "COMPLETED_WITH_WARNINGS",
    });
    const after = await poll(job.id);
    expect(after.status).toBe("COMPLETED_WITH_WARNINGS");
    expect(after.pages.byStatus.SKIPPED).toBe(1);
  });

  it("비밀을 파기한 잡은 자격증명을 다시 넣기 전까지 재시도를 거부한다", async () => {
    const job = await createMigrationJob({
      provider: "CONFLUENCE_DC",
      targetSpaceId: "sp1",
      mode: "IMPORT",
      source: SOURCE,
      options: { forgetCredentials: true },
    });
    await discoverAndStart(job.id);
    await runToEnd(job.id);
    expect((await getMigrationJob(job.id)).credentialsForgotten).toBe(true);

    await expect(retryMigrationItems(job.id, { filter: { status: "DEAD_LETTER" } })).rejects.toThrow(
      "원본 자격증명을 파기한 작업입니다",
    );
    await expect(startMigrationRun(job.id, "DELTA")).rejects.toThrow("원본 자격증명을 파기한 작업입니다");
    await updateMigrationCredentials(job.id, "new-secret");
    expect(localStorage.getItem("wiki.v1")).not.toContain("new-secret");
    expect((await getMigrationJob(job.id)).credentialsForgotten).toBe(false);
    expect((await retryMigrationItems(job.id, { filter: { status: "DEAD_LETTER" } })).affected).toBe(1);
  });
});

describe("이관 목업 — 300만 항목 시나리오(SITE)", () => {
  async function siteJob() {
    const job = await createMigrationJob({
      provider: "CONFLUENCE_ARCHIVE",
      mode: "IMPORT",
      targetSpaceId: "sp1",
      sourceInstanceId: "wiki.example.com",
      location: { kind: "MOUNT", path: "confluence/site-backup-2026-11.zip" },
      options: { propagateDeletes: "TRASH" },
    });
    await discoverMigrationJob(job.id);
    await poll(job.id, 2);
    await startMigrationJob(job.id);
    return job;
  }

  it("발견은 두 폴링에 걸쳐 300만 건·첨부 2,000만 개가 되고, 진행 중 RUNNING·DEFERRED 창이 있다", async () => {
    const job = await siteJob();
    const status = await poll(job.id);

    expect(status.discovery.discovered).toBe(3_000_000);
    expect(status.blobs.total).toBe(20_000_000);
    expect(status.pages.byStatus.RUNNING).toBe(32);
    expect(status.pages.byStatus.DEFERRED).toBe(500);
    expect(status.pages.byStatus.DEAD_LETTER).toBe(Math.floor(250_000 / 997));
    expect(status.progress?.etaSeconds).toBeGreaterThan(3600);
  });

  it("세 번째 폴링은 스테이징 용량으로 멈춘다", async () => {
    const job = await siteJob();
    await poll(job.id, 2);
    const capacity = await poll(job.id);
    expect(capacity.pausedReason).toBe("CAPACITY");
    expect(capacity.staging?.acceptingBytes).toBe(false);
  });

  /** 수백만 행에서도 한 쪽 크기만큼만 일해야 한다 — 끝까지 이어 읽어도 겹침·빠짐이 없어야 한다. */
  it("데드레터 키셋은 쪽을 이어 읽어도 겹치지 않고 nextAfter null에서 끝난다", async () => {
    const job = await siteJob();
    await poll(job.id);

    const seen: string[] = [];
    let after: string | null = "0";
    let pages = 0;
    while (after !== null) {
      const page: MigrationItemPage = await listMigrationItems(job.id, { status: "DEAD_LETTER", after, limit: 100 });
      seen.push(...page.items.map((i) => i.id));
      after = page.nextAfter;
      pages += 1;
    }
    expect(seen).toHaveLength(Math.floor(250_000 / 997));
    expect(new Set(seen).size).toBe(seen.length);
    expect(pages).toBe(3);
  });

  it("오류 코드로 거르면 total은 -1(모름)이고 그 코드만 온다", async () => {
    const job = await siteJob();
    await poll(job.id);

    const page = await listMigrationItems(job.id, { code: "ATTACHMENT_TOO_LARGE", after: "0", limit: 10 });
    expect(page.total).toBe(-1);
    expect(page.items.every((i) => i.lastErrorCode === "ATTACHMENT_TOO_LARGE")).toBe(true);
    expect(page.nextAfter).not.toBeNull();
  });

  it("이슈 표본은 코드마다 1,000건까지만, 나머지는 overflow로 센다", async () => {
    const job = await siteJob();
    await poll(job.id);

    const { summary } = await listMigrationIssues(job.id);
    const author = summary.find((r) => r.code === "AUTHOR_UNMAPPED")!;
    expect(author.rows).toBe(1000);
    expect(author.overflow).toBe(author.total - 1000);

    const first = await listMigrationIssues(job.id, { code: "AUTHOR_UNMAPPED", after: "0", limit: 500 });
    const second = await listMigrationIssues(job.id, { code: "AUTHOR_UNMAPPED", after: first.nextAfter!, limit: 500 });
    expect(first.samples).toHaveLength(500);
    expect(second.samples).toHaveLength(500);
    expect(second.nextAfter).toBeNull();
  });

  it("첨부 원장 키셋은 완료 구간 뒤로 진행 중·대기를 잇는다", async () => {
    const job = await siteJob();
    await poll(job.id);

    const running = await listMigrationBlobs(job.id, { status: "RUNNING", after: "0" });
    expect(running.items).toHaveLength(8);
    expect(running.items.every((b) => b.transferredBytes > 0 || b.declaredSize === 0)).toBe(true);
    const completed = await listMigrationBlobs(job.id, { status: "COMPLETED", after: "0", limit: 3 });
    expect(completed.nextAfter).toBe("3");
  });

  it("첨부 데드레터는 문서를 막지 않고, 문서 데드레터를 모두 건너뛰면 경고 완료가 된다", async () => {
    const job = await siteJob();
    await poll(job.id, 13);

    const status = await getMigrationStatus(job.id);
    expect(status.status).toBe("FAILED");
    expect(status.blobs.byStatus.DEAD_LETTER).toBe(50);
    const deadBlobs = await listMigrationBlobs(job.id, { status: "DEAD_LETTER", after: "0", limit: 20 });
    expect(deadBlobs.items).toHaveLength(20);
    expect(deadBlobs.items.every((b) => b.lastErrorCode === "ATTACHMENT_UNEXPECTED_FAILURE")).toBe(true);
    expect(deadBlobs.nextAfter).toBe(String(20 * 400_000));
    const { summary } = await listMigrationIssues(job.id);
    expect(summary.find((r) => r.code === "ATTACHMENT_UNEXPECTED_FAILURE")?.total).toBe(50);

    const skipped = await skipMigrationItems(job.id, { filter: { status: "DEAD_LETTER" } }, "원본 손상 — 승인된 손실");
    expect(skipped.jobStatus).toBe("COMPLETED_WITH_WARNINGS");
  });

  it("첨부 재시도는 고른 것·전부를 되살리고, 첨부 데드레터가 없어지면 경고 완료가 그대로 남는 건 건너뜀 때문뿐이다", async () => {
    const pending = await makeJob();
    await expect(retryMigrationBlobs(pending.id, { all: true })).rejects.toThrow("시작하지 않았거나");
    const job = await siteJob();
    await poll(job.id, 13);
    await skipMigrationItems(job.id, { filter: { status: "DEAD_LETTER" } }, "승인된 손실");

    const one = await retryMigrationBlobs(job.id, { ids: [String(400_000)] });
    expect(one).toMatchObject({ accepted: false, affectedBlobs: 1, affectedItems: 1, jobStatus: "RUNNING" });
    expect((await getMigrationStatus(job.id)).blobs.byStatus.DEAD_LETTER).toBe(49);

    const rest = await retryMigrationBlobs(job.id, { all: true, errorCode: "ATTACHMENT_UNEXPECTED_FAILURE" });
    expect(rest.affectedBlobs).toBe(49);
    const after = await poll(job.id);
    expect(after.blobs.byStatus.DEAD_LETTER).toBeUndefined();
    // 문서를 건너뛴 승인된 손실이 남아 있으니 여전히 경고 완료다
    expect(after.status).toBe("COMPLETED_WITH_WARNINGS");
    expect((await listMigrationBlobs(job.id, { status: "DEAD_LETTER", after: "0" })).items).toEqual([]);
    // 이슈는 이력이다 — 재시도해도 집계는 줄지 않는다
    expect((await listMigrationIssues(job.id)).summary.find((r) => r.code === "ATTACHMENT_UNEXPECTED_FAILURE")?.total).toBe(50);
  });

  it("끝나면 대조 리포트가 첨부 1건 차이를 RECONCILIATION_GAP으로 드러내고 CSV로 내려받는다", async () => {
    const job = await siteJob();
    await expect(getMigrationReconciliation(job.id)).rejects.toThrow("끝난 잡에서만");
    await poll(job.id, 13);

    // 서버처럼 비동기 — 첫 요청은 계산 중이고 CSV도 아직 받을 수 없다
    expect((await getMigrationReconciliation(job.id)).status).toBe("RUNNING");
    await expect(downloadMigrationReconciliationCsv(job.id)).rejects.toThrow("아직 준비되지 않았습니다");
    const recon = await getMigrationReconciliation(job.id);
    expect(recon.status).toBe("READY");
    expect(recon.explained).toBe(false);
    expect(recon.rows.find((r) => r.metric === "ATTACHMENTS")?.gap).toBe(1);
    const csv = await downloadMigrationReconciliationCsv(job.id);
    expect(csv.filename).toBe(`migration-${job.id}-reconciliation.csv`);
    expect(csv.content.split("\n")[0]).toBe("구분,원본,원장 완료,원장 데드레터,원장 건너뜀,위키 실측,차이");
  });

  it("델타 실행은 끝난 잡에서만, 끝나면 삭제 후보가 생기고 대량 삭제 가드가 걸린다", async () => {
    const job = await siteJob();
    await expect(startMigrationRun(job.id, "DELTA")).rejects.toThrow("끝난 잡에서만");
    await poll(job.id, 13);

    await startMigrationRun(job.id, "DELTA");
    await poll(job.id, 2);
    const runs = await listMigrationRuns(job.id);
    expect(runs!.map((r) => r.type)).toEqual(["DELTA", "FULL"]);
    expect(runs![0].changed).toBe(30_000);
    expect(runs![0].deletedCandidates).toBe(4_200);

    const candidates = await listMigrationDeleteCandidates(job.id, { after: "0", limit: 50 });
    expect(candidates.total).toBe(4_200);
    expect(candidates.guardExceeded).toBe(true);
    expect(candidates.guardThreshold).toBe(1000);

    await expect(approveMigrationDeletes(job.id, { all: true })).rejects.toThrow("대량 삭제 확인");
    expect(await approveMigrationDeletes(job.id, { ids: ["1", "2"] })).toEqual({ approved: 2, trashed: 2, rejected: 0 });
    expect(await approveMigrationDeletes(job.id, { all: true, confirmLargeDelete: true })).toEqual({ approved: 4_198, trashed: 4_198, rejected: 0 });
    const after = await listMigrationDeleteCandidates(job.id, { after: "0", limit: 3 });
    expect(after.items.every((c) => c.status === "TRASHED")).toBe(true);
  });

  it("삭제 전파가 꺼진 잡은 승인을 거부한다(보고만)", async () => {
    const job = await createMigrationJob({
      provider: "CONFLUENCE_DC",
      targetSpaceId: "sp1",
      mode: "IMPORT",
      source: SOURCE,
      options: { propagateDeletes: "REPORT" },
    });
    await expect(approveMigrationDeletes(job.id, { all: true })).rejects.toThrow("보고만");
  });
});
