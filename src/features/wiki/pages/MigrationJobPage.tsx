import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { Banner, Button, ConfirmDialog, EmptyState, Table, Tabs, TextField, useToast } from "@chanho/react";
import { ArrowLeft, Ban, DatabaseBackup, KeyRound, Link2, Pause, Play, Search } from "lucide-react";
import { SettingsHeader } from "../components/SettingsItem";
import type { MigrationJob, MigrationJobStatusView, Space } from "../store/types";
import {
  cancelMigrationJob,
  discoverMigrationJob,
  getMigrationJob,
  getMigrationStatus,
  listSpaces,
  pauseMigrationJob,
  rerunMigrationLinkFixup,
  resumeMigrationJob,
  startMigrationJob,
  updateMigrationCredentials,
} from "../store/wikiStore";
import { formatBytes, formatCount, formatDuration, secondsUntil } from "../lib/migrationFormat";
import { isFinishedJob, issueCodeLabel, modeLabel, providerLabel } from "../lib/migrationLabels";
import { SettingsSkeleton } from "../components/WikiSkeleton";
import { JobStatusValue, SeverityValue } from "../components/migration/MigrationValue";
import { MigrationProgressPanel } from "../components/migration/MigrationProgressPanel";
import { MigrationOverviewTab } from "../components/migration/MigrationOverviewTab";
import { MigrationIssuesTab } from "../components/migration/MigrationIssuesTab";
import { MigrationItemsTab } from "../components/migration/MigrationItemsTab";
import { MigrationBlobsTab } from "../components/migration/MigrationBlobsTab";
import { MigrationReconciliationTab } from "../components/migration/MigrationReconciliationTab";
import { MigrationRunsTab } from "../components/migration/MigrationRunsTab";

/**
 * 마이그레이션 상세(`/admin/migrations/:jobId`, M1 → WIKI-2).
 *
 * 폴링은 **`/status` 하나만** 5초마다(AC-F.1) — 잡이 돌거나 일시정지 중이거나 원본 확인이 도는 동안만, 그리고
 * 탭이 보일 때만 묻는다(document.hidden이면 멈추고 돌아오면 바로 한 번 묻는다). 탭 데이터(항목·이슈·첨부·대조)는
 * 탭을 열 때만 키셋으로 읽는다 — 300만 항목 잡에서 상세를 열어 둬도 서버가 집계 테이블 외에는 일하지 않는다.
 */

const POLL_MS = 5000;
/** 일시 실패 뒤에는 간격을 늘려 다시 묻는다(5→10→20→40→80초 상한) — 한 번 실패로 폴링이 영영 멈추면 안 된다. */
const MAX_BACKOFF_STEPS = 4;

export function pollDelay(failures: number): number {
  return POLL_MS * 2 ** Math.min(Math.max(failures, 0), MAX_BACKOFF_STEPS);
}

function shouldPoll(status: MigrationJobStatusView | null): boolean {
  if (!status) return false;
  return status.status === "RUNNING" || status.status === "PAUSED" || status.discovery.state === "RUNNING";
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

function titleOf(job: MigrationJob): string {
  if (job.source) return `${job.source.spaceKey} 이관`;
  const path = job.location?.path ?? job.location?.uri;
  if (path) return `${path.split("/").pop()} 이관`;
  return `${providerLabel(job.provider)} 이관`;
}

export function MigrationJobPage() {
  const { jobId = "" } = useParams();
  const toast = useToast();
  const visible = usePageVisible();
  const [job, setJob] = useState<MigrationJob | null>(null);
  const [status, setStatus] = useState<MigrationJobStatusView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [tab, setTab] = useState("overview");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [secret, setSecret] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const lastStatus = useRef<string | null>(null);
  const [pollFailures, setPollFailures] = useState(0);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const refreshJob = useCallback(async () => {
    setJob(await getMigrationJob(jobId));
  }, [jobId]);

  const refreshStatus = useCallback(async () => {
    const next = await getMigrationStatus(jobId);
    setStatus(next);
    setNow(Date.now());
    setError(null);
    // 상태가 바뀌는 순간(완료·실패·일시정지)에만 상세를 다시 읽는다 — 잡 이슈·옵션은 폴링 대상이 아니다.
    if (lastStatus.current !== null && lastStatus.current !== next.status) await refreshJob();
    lastStatus.current = next.status;
  }, [jobId, refreshJob]);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  useEffect(() => {
    lastStatus.current = null;
    void (async () => {
      await refreshJob();
      await refreshStatus();
    })().catch(fail);
    void listSpaces()
      .then(setSpaces)
      .catch(() => setSpaces([]));
  }, [refreshJob, refreshStatus, loadAttempt]);

  // 돌 때만, 보일 때만 따라간다. status가 바뀔 때마다 타이머를 다시 건다(겹치는 요청이 없다).
  const polling = shouldPoll(status) && visible;
  // 실패하면 status가 그대로라 다음 타이머가 걸리지 않는다 — 실패 횟수를 의존성에 넣어 늘린 간격으로 다시 건다.
  useEffect(() => {
    if (!polling) return;
    const timer = setTimeout(() => {
      void refreshStatus()
        .then(() => setPollFailures(0))
        .catch((e: unknown) => {
          fail(e);
          setPollFailures((n) => n + 1);
        });
    }, pollDelay(pollFailures));
    return () => clearTimeout(timer);
  }, [polling, status, refreshStatus, pollFailures]);

  // 다시 보이면 기다리지 않고 한 번 묻는다 — 숨어 있던 동안의 변화를 바로 보인다.
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current && shouldPoll(status)) void refreshStatus().catch(fail);
    wasVisible.current = visible;
  }, [visible, status, refreshStatus]);

  // 속도 제한 배지의 남은 초 — 제한 중이고 보일 때만 1초마다 다시 센다.
  const throttleUntil = status?.throttle?.pausedUntil ?? null;
  const throttleLeft = secondsUntil(throttleUntil, now);
  useEffect(() => {
    if (throttleLeft <= 0 || !visible) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [throttleLeft, visible, now]);

  const run = async (title: string, action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await refreshJob();
      await refreshStatus();
    } catch (e) {
      toast({ title, description: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  // 상세는 읽었는데 첫 상태 조회가 실패해도 같은 오류 화면이다 — 스켈레톤에 영원히 머물면 원인도 길도 없다.
  if (error !== null && (job === null || status === null)) {
    return (
      <div className="space-settings">
        <EmptyState
          title="마이그레이션을 불러올 수 없습니다"
          description={error}
          primaryAction={{
            label: "다시 시도",
            onClick: () => {
              setError(null);
              setLoadAttempt((n) => n + 1);
            },
          }}
        />
      </div>
    );
  }

  if (job === null || status === null) {
    return <SettingsSkeleton label="마이그레이션 불러오는 중" lines={6} />;
  }

  const current = status.status;
  const finished = isFinishedJob(current);
  const targetSpace = spaces.find((s) => s.id === job.targetSpaceId);
  const jobIssues = job.jobIssues ?? [];
  const discovering = status.discovery.state === "RUNNING";
  const failedCount =
    (status.pages.byStatus.DEAD_LETTER ?? 0) + (status.pages.byStatus.RETRY_WAIT ?? 0);

  return (
    <div className="space-settings migration-wide">
      <Link className="migration-back" to="/admin/migrations">
        <ArrowLeft size={14} aria-hidden="true" /> 마이그레이션 목록
      </Link>

      <SettingsHeader
        icon={<DatabaseBackup size={20} aria-hidden="true" />}
        title={titleOf(job)}
        description={`${providerLabel(job.provider)} · ${modeLabel(job.mode)} · 대상 ${
          targetSpace ? targetSpace.name : `스페이스 #${job.targetSpaceId}`
        }`}
        action={<JobStatusValue status={current} />}
      />

      <div className="space-settings-form migration-detail">
        {error !== null ? <Banner variant="danger">{error}</Banner> : null}

        {throttleLeft > 0 ? (
          <Banner variant="warning">
            원본이 속도를 제한 중 — {formatDuration(throttleLeft)} 후 재개
            {status.throttle?.rateFactor !== null && status.throttle?.rateFactor !== undefined && status.throttle.rateFactor < 1
              ? ` · 요청 속도 ${Math.round(status.throttle.rateFactor * 100)}%로 낮춤`
              : ""}
          </Banner>
        ) : null}
        {status.pausedReason === "CAPACITY" ? (
          <Banner variant="warning">
            스테이징 용량이 차 첨부 전송을 잠시 멈췄습니다
            {status.staging ? ` — 사용 ${formatBytes(status.staging.usedBytes)} / 상한 ${formatBytes(status.staging.limitBytes)}` : ""}
            . 전송이 끝난 파일이 정리되면 이어집니다.
          </Banner>
        ) : null}
        {current === "PAUSED" ? (
          <Banner variant="info">관리자가 일시정지했습니다 — 진행 중이던 항목만 마무리하고 새로 집지 않습니다.</Banner>
        ) : null}
        {job.credentialsForgotten ? (
          <form
            className="migration-credentials"
            aria-label="원본 자격증명 다시 넣기"
            onSubmit={(e) => {
              e.preventDefault();
              if (!secret.trim()) return;
              void run("자격증명을 넣지 못했습니다", async () => {
                await updateMigrationCredentials(job.id, secret);
                // 비밀은 보낸 순간 화면에서도 지운다.
                setSecret("");
                toast({ title: "원본 자격증명을 다시 넣었습니다", appearance: "success" });
              });
            }}
          >
            <Banner variant="info">
              잡이 끝나 원본 자격증명을 파기했습니다 — 재시도·델타 실행 전에 다시 넣으세요.
            </Banner>
            <div className="migration-filters">
              <TextField
                label="원본 자격증명(토큰·비밀 키)"
                type="password"
                autoComplete="off"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
              <Button type="submit" variant="subtle" disabled={busy || !secret.trim()} iconBefore={<KeyRound size={16} aria-hidden="true" />}>
                다시 넣기
              </Button>
            </div>
          </form>
        ) : null}
        {status.discovery.state === "FAILED" ? (
          <Banner variant="danger">
            원본 확인이 실패했습니다{status.discovery.error ? `: ${status.discovery.error}` : ""} — 다시 누르면 마지막
            체크포인트부터 잇습니다.
          </Banner>
        ) : null}

        <div className="migration-actions">
          <Button
            variant="subtle"
            disabled={busy || current !== "PENDING" || discovering}
            loading={discovering}
            iconBefore={<Search size={16} aria-hidden="true" />}
            onClick={() =>
              void run("원본을 확인하지 못했습니다", async () => {
                await discoverMigrationJob(job.id);
                toast({ title: "원본 확인을 시작했습니다", description: "끝나면 확인한 수가 진행률에 나옵니다.", appearance: "success" });
              })
            }
          >
            원본 발견
          </Button>
          <Button
            disabled={busy || current !== "PENDING" || discovering || status.discovery.discovered === 0}
            iconBefore={<Play size={16} aria-hidden="true" />}
            onClick={() => void run("시작하지 못했습니다", () => startMigrationJob(job.id))}
          >
            시작
          </Button>
          {current === "PAUSED" ? (
            <Button
              disabled={busy}
              iconBefore={<Play size={16} aria-hidden="true" />}
              onClick={() => void run("재개하지 못했습니다", () => resumeMigrationJob(job.id))}
            >
              재개
            </Button>
          ) : (
            <Button
              variant="subtle"
              disabled={busy || current !== "RUNNING"}
              iconBefore={<Pause size={16} aria-hidden="true" />}
              onClick={() => void run("일시정지하지 못했습니다", () => pauseMigrationJob(job.id))}
            >
              일시정지
            </Button>
          )}
          <Button
            variant="danger"
            disabled={busy || !(current === "PENDING" || current === "RUNNING" || current === "PAUSED")}
            iconBefore={<Ban size={16} aria-hidden="true" />}
            onClick={() => setConfirmCancel(true)}
          >
            취소
          </Button>
          {/*
            끝난 잡에만 낸다. 도는 중에는 서버가 409를 주고, 끝나기 전에는 정리할 결과 자체가 없다. 다시 눌러도
            안전한 작업이라 확인 대화상자는 두지 않는다 — 이미 정리된 문서는 손대지 않고 touched 0으로 돌아온다.
          */}
          {finished ? (
            <Button
              variant="subtle"
              disabled={busy}
              iconBefore={<Link2 size={16} aria-hidden="true" />}
              onClick={() =>
                void run("링크 정리를 다시 돌리지 못했습니다", async () => {
                  const result = await rerunMigrationLinkFixup(job.id);
                  toast({
                    title: `링크 정리: ${formatCount(result.touched)}건 갱신, ${formatCount(result.failed)}건 실패`,
                    appearance: result.failed > 0 ? "danger" : "success",
                  });
                })
              }
            >
              링크 정리 다시 실행
            </Button>
          ) : null}
        </div>

        <MigrationProgressPanel status={status} />

        {/* 시험 실행은 문서를 만들지 않으므로 갈 곳이 없다 — 링크는 실제 이관에서만 뜬다 */}
        {finished && current !== "FAILED" && job.mode === "IMPORT" ? (
          <Banner variant="info">
            이관이 끝났습니다.{" "}
            <Link to={`/spaces/${job.targetSpaceId}`}>{targetSpace ? targetSpace.name : "대상 스페이스"} 열기</Link>
          </Banner>
        ) : null}

        {/*
          첨부만 실패한 잡도 경고 완료다(BE1 마감 규칙). 문서는 데드레터가 아니라 항목 재시도 대상이 아니다 — 첨부 탭의
          첨부 재시도(`POST /blobs/retry`)로 되살리고, 다 옮기면 완료로 바뀐다.
        */}
        {current === "COMPLETED_WITH_WARNINGS" && (status.blobs.byStatus.DEAD_LETTER ?? 0) > 0 ? (
          <Banner variant="warning" action={{ label: "첨부 보기", onClick: () => setTab("blobs") }}>
            경고와 함께 완료 — 실패한 첨부 {formatCount(status.blobs.byStatus.DEAD_LETTER ?? 0)}건. 첨부 탭에서 목록·사유를 보고
            다시 시도할 수 있습니다.
          </Banner>
        ) : null}

        {/*
          잡 단위 손실 — 항목 표에도 이슈 집계에도 나오지 않는다(어느 항목에도 매달려 있지 않다). 여기서 보여주지
          않으면 링크 정리 실패가 화면 어디에도 남지 않는다. 대개 빈 목록이라 없을 때는 섹션째 그리지 않는다.
        */}
        {jobIssues.length > 0 ? (
          <section aria-labelledby="migration-job-issues-title">
            <h2 className="migration-section-title" id="migration-job-issues-title">
              잡 이슈
            </h2>
            <Table
              aria-label="잡 이슈"
              columns={[
                { key: "severity", header: "심각도", render: (row) => <SeverityValue severity={row.severity} /> },
                { key: "code", header: "코드" },
                { key: "meaning", header: "설명" },
                { key: "sourcePath", header: "위치" },
                { key: "occurrences", header: "발생", align: "right", render: (row) => `${formatCount(row.occurrences)}건` },
              ]}
              rows={jobIssues.map((issue) => ({
                ...issue,
                // 같은 code가 여러 문서에서 날 수 있어 위치까지 합쳐야 행이 갈린다
                id: `${issue.code}:${issue.sourcePath}`,
                meaning: issueCodeLabel(issue.code) || "-",
              }))}
            />
          </section>
        ) : null}

        <Tabs
          label="이관 상세"
          value={tab}
          onValueChange={setTab}
          className="migration-tabs"
          items={[
            { value: "overview", label: "개요", content: <MigrationOverviewTab job={job} status={status} /> },
            {
              value: "issues",
              label: `이슈 ${formatCount(status.issues.errors + status.issues.warnings + status.issues.infos)}`,
              ariaLabel: "이슈",
              content: <MigrationIssuesTab jobId={job.id} />,
            },
            {
              value: "items",
              label: `실패 항목 ${formatCount(failedCount)}`,
              ariaLabel: "실패 항목",
              content: (
                <MigrationItemsTab
                  jobId={job.id}
                  targetSpaceId={job.targetSpaceId}
                  statusTotals={status.pages.byStatus}
                  onChanged={() => void refreshStatus().catch(fail)}
                />
              ),
            },
            {
              value: "blobs",
              label: "첨부",
              content: (
                <MigrationBlobsTab
                  jobId={job.id}
                  total={status.blobs.total}
                  deadCount={status.blobs.byStatus.DEAD_LETTER ?? 0}
                  onChanged={() => void (async () => {
                    await refreshJob();
                    await refreshStatus();
                  })().catch(fail)}
                />
              ),
            },
            {
              value: "reconciliation",
              label: "대조 리포트",
              content: <MigrationReconciliationTab key={current} jobId={job.id} finished={finished} />,
            },
            {
              value: "runs",
              label: "실행 이력·델타",
              content: (
                <MigrationRunsTab
                  jobId={job.id}
                  finished={finished}
                  options={job.options}
                  onChanged={() => void (async () => {
                    await refreshJob();
                    await refreshStatus();
                  })().catch(fail)}
                />
              ),
            },
          ]}
        />
      </div>

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="이관을 취소할까요?"
        description="이미 옮긴 문서는 그대로 남고, 남은 항목은 처리하지 않습니다. 취소한 잡은 다시 시작할 수 없습니다."
        confirmLabel="이관 취소"
        cancelLabel="계속 진행"
        danger
        loading={busy}
        onConfirm={() => {
          setConfirmCancel(false);
          void run("취소하지 못했습니다", () => cancelMigrationJob(job.id));
        }}
      />
    </div>
  );
}
