import { useEffect, useState } from "react";
import { Banner, Button, Checkbox, ConfirmDialog, EmptyState, Table, useToast } from "@chanho/react";
import { RotateCcw, Trash2 } from "lucide-react";
import type { MigrationDeleteCandidate, MigrationJobOptions, MigrationRun } from "../../store/types";
import {
  approveMigrationDeletes,
  listMigrationDeleteCandidates,
  listMigrationRuns,
  startMigrationRun,
} from "../../store/wikiStore";
import { formatCount, formatDateTime } from "../../lib/migrationFormat";
import { DeleteStatusValue, JobStatusValue, RunTypeValue } from "./MigrationValue";
import { KeysetFooter } from "./MigrationIssuesTab";
import { useKeysetList } from "./useKeysetList";

/**
 * 실행 이력·델타(W6) — 잡 하나에 FULL·DELTA 실행이 여러 번 있다. 델타는 끝난 잡에서 변경분만 다시 훑는다.
 * 원본에서 사라진 문서는 **연속 두 번의 전체 스캔에서 모두 안 보여야** 후보가 되고, 기본은 보고만 한다.
 * 삭제 전파(propagateDeletes=TRASH)인 잡만 승인해 위키 휴지통으로 보낸다(복구 가능, 영구 삭제 없음 — D-07).
 * 후보가 대량 삭제 가드(잡 문서의 2% 또는 1,000건)를 넘으면 전체 승인 전에 따로 확인을 받는다.
 */
export function MigrationRunsTab({
  jobId,
  finished,
  options,
  onChanged,
}: {
  jobId: string;
  finished: boolean;
  options: MigrationJobOptions | null | undefined;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [runs, setRuns] = useState<MigrationRun[] | null | "unsupported">(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmAll, setConfirmAll] = useState(false);
  const [largeAck, setLargeAck] = useState(false);
  const [meta, setMeta] = useState<{ total: number; guardExceeded: boolean; guardThreshold: number }>({
    total: 0,
    guardExceeded: false,
    guardThreshold: 1000,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    listMigrationRuns(jobId)
      .then((r) => alive && setRuns(r ?? "unsupported"))
      .catch((e: unknown) => alive && setRunsError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [jobId, version, finished]);

  const candidates = useKeysetList<MigrationDeleteCandidate>(`${jobId}:${version}:${finished}`, async (after) => {
    const page = await listMigrationDeleteCandidates(jobId, { after, limit: 50 });
    setMeta({ total: page.total, guardExceeded: page.guardExceeded, guardThreshold: page.guardThreshold });
    return page;
  });

  // 옵션을 모르면(구버전 응답) 승인 버튼을 보이고 판정은 서버에 맡긴다.
  const reportOnly = options?.propagateDeletes === "REPORT" || (options !== null && options !== undefined && !options.propagateDeletes);

  const refresh = () => {
    setSelected(new Set());
    setVersion((v) => v + 1);
    onChanged();
  };

  const startDelta = async () => {
    setBusy(true);
    try {
      await startMigrationRun(jobId, "DELTA");
      toast({ title: "델타 실행을 시작했습니다", description: "바뀐 문서만 다시 옮깁니다.", appearance: "success" });
      refresh();
    } catch (e) {
      toast({ title: "델타 실행을 시작하지 못했습니다", description: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const approve = async (input: { ids?: string[]; all?: boolean; confirmLargeDelete?: boolean }) => {
    setBusy(true);
    try {
      const result = await approveMigrationDeletes(jobId, input);
      toast({
        title: `${formatCount(result.trashed)}건을 위키 휴지통으로 보냈습니다`,
        // 위키가 거부한 후보(사람이 만든 하위 문서·키 불일치)는 이슈로 남는다 — 숨기지 않는다.
        description: result.rejected > 0 ? `위키가 ${formatCount(result.rejected)}건을 거부했습니다 — 이슈 탭을 확인하세요` : undefined,
        appearance: result.rejected > 0 ? "danger" : "success",
      });
      setConfirmAll(false);
      setLargeAck(false);
      refresh();
    } catch (e) {
      toast({ title: "삭제를 승인하지 못했습니다", description: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="migration-tab">
      <section aria-labelledby="migration-runs-title">
        <div className="migration-subhead">
          <h3 className="migration-count-title" id="migration-runs-title">
            실행 이력
          </h3>
          <Button
            size="small"
            disabled={busy || !finished}
            iconBefore={<RotateCcw size={14} aria-hidden="true" />}
            onClick={() => void startDelta()}
          >
            델타 실행
          </Button>
        </div>
        {!finished ? <p className="migration-hint">델타는 잡이 끝난 뒤에 바뀐 문서만 다시 옮깁니다.</p> : null}
        {runsError !== null ? <Banner variant="danger">실행 이력을 불러오지 못했습니다: {runsError}</Banner> : null}
        {runs === "unsupported" ? (
          <p className="migration-hint">이 서버는 아직 실행 이력을 제공하지 않습니다.</p>
        ) : runs === null ? null : runs.length === 0 ? (
          <p className="migration-hint">아직 실행한 적이 없습니다.</p>
        ) : (
          <Table
            aria-label="실행 이력"
            density="compact"
            columns={[
              { key: "type", header: "종류", render: (row) => <RunTypeValue type={row.type} /> },
              { key: "status", header: "상태", render: (row) => <JobStatusValue status={row.status} /> },
              { key: "changed", header: "처리 대상", align: "right", render: (row) => `${formatCount(row.changed)}건` },
              {
                key: "deletedCandidates",
                header: "삭제 후보",
                align: "right",
                render: (row) => (row.type === "DELTA" ? `${formatCount(row.deletedCandidates)}건` : "-"),
              },
              { key: "startedAt", header: "시작", render: (row) => formatDateTime(row.startedAt) },
              { key: "completedAt", header: "끝", render: (row) => formatDateTime(row.completedAt) },
            ]}
            rows={runs}
          />
        )}
      </section>

      <section aria-labelledby="migration-deletes-title">
        <div className="migration-subhead">
          <h3 className="migration-count-title" id="migration-deletes-title">
            원본 삭제 후보
          </h3>
          {!reportOnly && meta.total > 0 ? (
            <div className="migration-bulk-actions">
              <Button
                size="small"
                variant="subtle"
                disabled={busy || selected.size === 0}
                iconBefore={<Trash2 size={14} aria-hidden="true" />}
                onClick={() => void approve({ ids: [...selected] })}
              >
                선택 승인{selected.size > 0 ? ` (${selected.size})` : ""}
              </Button>
              <Button
                size="small"
                variant="danger"
                disabled={busy}
                iconBefore={<Trash2 size={14} aria-hidden="true" />}
                onClick={() => setConfirmAll(true)}
              >
                전체 승인
              </Button>
            </div>
          ) : null}
        </div>
        <p className="migration-hint">
          연속 두 번의 전체 확인에서 모두 보이지 않은 문서만 후보가 됩니다. 승인하면 위키 휴지통으로 가며 복구할 수 있습니다.
        </p>
        {reportOnly ? (
          <Banner variant="info">이 잡은 원본 삭제를 보고만 합니다(삭제 전파 꺼짐). 위키 문서는 그대로 둡니다.</Banner>
        ) : null}
        {/* 보고 전용 잡은 지울 일이 없다 — 대량 삭제 경고는 승인할 수 있을 때만 의미가 있다 */}
        {meta.guardExceeded && !reportOnly ? (
          <Banner variant="warning">
            삭제 후보 {formatCount(meta.total)}건이 대량 삭제 기준({formatCount(meta.guardThreshold)}건)을 넘습니다 — 전체
            승인 전에 원본 권한·토큰 범위가 바뀌지 않았는지 확인하세요.
          </Banner>
        ) : null}
        {candidates.error !== null ? <Banner variant="danger">삭제 후보를 불러오지 못했습니다: {candidates.error}</Banner> : null}
        {!candidates.loading && candidates.items.length === 0 && candidates.error === null ? (
          <EmptyState title="삭제 후보가 없습니다" description="델타 실행이 원본에서 사라진 문서를 찾으면 여기에 모입니다." />
        ) : (
          <>
            <Table
              aria-label="원본 삭제 후보"
              density="compact"
              loading={candidates.loading && candidates.items.length === 0}
              columns={[
                ...(reportOnly
                  ? []
                  : [
                      {
                        key: "select",
                        header: "선택",
                        ariaLabel: "선택",
                        adjustable: false,
                        width: "56px",
                        render: (row: MigrationDeleteCandidate) => (
                          <Checkbox
                            label={`${row.externalObjectId} 선택`}
                            labelHidden
                            disabled={row.status !== "PENDING"}
                            checked={selected.has(row.id)}
                            onCheckedChange={(on) => toggle(row.id, on === true)}
                          />
                        ),
                      },
                    ]),
                { key: "externalObjectId", header: "원본 항목" },
                { key: "title", header: "제목", render: (row: MigrationDeleteCandidate) => row.title ?? "-" },
                {
                  key: "status",
                  header: "상태",
                  render: (row: MigrationDeleteCandidate) => <DeleteStatusValue status={row.status} />,
                },
                {
                  key: "detectedAt",
                  header: "찾은 시각",
                  render: (row: MigrationDeleteCandidate) => formatDateTime(row.detectedAt),
                },
              ]}
              rows={candidates.items}
            />
            <KeysetFooter
              shown={candidates.items.length}
              total={meta.total}
              unit="건"
              hasMore={candidates.hasMore}
              loading={candidates.loading}
              onMore={candidates.loadMore}
            />
          </>
        )}
      </section>

      <ConfirmDialog
        open={confirmAll}
        onOpenChange={(open) => {
          setConfirmAll(open);
          if (!open) setLargeAck(false);
        }}
        title={`삭제 후보 ${formatCount(meta.total)}건을 모두 승인할까요?`}
        description="승인한 문서는 위키 휴지통으로 갑니다. 영구 삭제는 하지 않으며 휴지통에서 복구할 수 있습니다."
        confirmLabel="모두 휴지통으로"
        danger
        loading={busy}
        onConfirm={() => {
          if (meta.guardExceeded && !largeAck) return;
          void approve({ all: true, confirmLargeDelete: meta.guardExceeded });
        }}
      >
        {meta.guardExceeded ? (
          <Checkbox
            label={`대량 삭제(${formatCount(meta.guardThreshold)}건 초과)임을 확인했습니다`}
            checked={largeAck}
            onCheckedChange={(on) => setLargeAck(on === true)}
          />
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
