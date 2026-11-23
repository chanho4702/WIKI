import { useState } from "react";
import { Banner, Button, Checkbox, ConfirmDialog, Select, Table, useToast } from "@chanho/react";
import { RotateCcw } from "lucide-react";
import type { MigrationBlob, MigrationBlobRetrySelection, MigrationItemStatus } from "../../store/types";
import { listMigrationBlobs, retryMigrationBlobs } from "../../store/wikiStore";
import { formatBytes, formatCount } from "../../lib/migrationFormat";
import { itemStatusLabel, stageLabel } from "../../lib/migrationLabels";
import { ItemStatusValue } from "./MigrationValue";
import { KeysetFooter } from "./MigrationIssuesTab";
import { useKeysetList } from "./useKeysetList";

const ALL = "__all";
const FILTERS: MigrationItemStatus[] = ["DEAD_LETTER", "RETRY_WAIT", "DEFERRED", "RUNNING", "PENDING", "COMPLETED"];

/**
 * 첨부 원장 — 2,000만 행이라 키셋으로만 읽는다. 원본 위치(locator)는 서버가 싣지 않는다.
 * 실패한 첨부(DEAD_LETTER)는 고른 것만 또는 전부 다시 시도한다(`POST /blobs/retry`, 확인 대화상자). 끝난 잡은 다시 돌고,
 * 첨부 데드레터가 더 없으면 경고 완료가 완료로 바뀐다. 대상이 많으면 서버가 백그라운드로 받는다(진행은 진행률에서).
 */
export function MigrationBlobsTab({
  jobId,
  total,
  deadCount,
  onChanged,
}: {
  jobId: string;
  total: number;
  /** 지금 데드레터인 첨부 수(상태 집계) — 있으면 실패 목록부터 연다. */
  deadCount: number;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<string>(deadCount > 0 ? "DEAD_LETTER" : ALL);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<MigrationBlobRetrySelection | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useKeysetList<MigrationBlob>(`${jobId}:${status}`, (after) =>
    listMigrationBlobs(jobId, { status: status === ALL ? undefined : (status as MigrationItemStatus), after, limit: 50 }),
  );

  const deadMode = status === "DEAD_LETTER";

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const retry = async (selection: MigrationBlobRetrySelection) => {
    setConfirm(null);
    setBusy(true);
    try {
      const result = await retryMigrationBlobs(jobId, selection);
      toast({
        title: result.accepted
          ? `첨부 약 ${formatCount(result.estimated)}건 재시도를 시작했습니다`
          : `첨부 ${formatCount(result.affectedBlobs)}건을 다시 시도합니다`,
        description: result.accepted ? "대상이 많아 서버가 나눠 처리합니다 — 진행률에서 확인하세요." : undefined,
        appearance: "success",
      });
      setSelected(new Set());
      await list.reload();
      onChanged();
    } catch (e) {
      // 비밀을 파기한 잡이면 서버 문구가 상단의 자격증명 다시 넣기로 안내한다.
      toast({ title: "첨부를 재시도하지 못했습니다", description: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="migration-tab">
      <div className="migration-filters">
        <Select
          label="상태"
          value={status}
          options={[{ value: ALL, label: "모든 상태" }, ...FILTERS.map((s) => ({ value: s, label: itemStatusLabel(s) }))]}
          onValueChange={(v) => {
            setStatus(v);
            setSelected(new Set());
          }}
        />
      </div>
      {deadMode ? (
        <div className="migration-bulk-actions">
          <Button
            size="small"
            disabled={busy || selected.size === 0}
            iconBefore={<RotateCcw size={14} aria-hidden="true" />}
            onClick={() => setConfirm({ ids: [...selected] })}
          >
            선택 첨부 재시도{selected.size > 0 ? ` (${selected.size})` : ""}
          </Button>
          <Button
            size="small"
            variant="subtle"
            disabled={busy || deadCount === 0}
            iconBefore={<RotateCcw size={14} aria-hidden="true" />}
            onClick={() => setConfirm({ all: true })}
          >
            실패한 첨부 전부 재시도
          </Button>
        </div>
      ) : null}
      {list.error !== null ? <Banner variant="danger">첨부를 불러오지 못했습니다: {list.error}</Banner> : null}
      <Table
        aria-label="첨부 원장"
        density="compact"
        loading={list.loading && list.items.length === 0}
        loadingLabel="첨부 불러오는 중"
        columns={[
          ...(deadMode
            ? [
                {
                  key: "select",
                  header: "선택",
                  ariaLabel: "선택",
                  adjustable: false,
                  width: "56px",
                  render: (row: MigrationBlob) => (
                    <Checkbox
                      label={`${row.filename} 선택`}
                      labelHidden
                      disabled={row.status !== "DEAD_LETTER"}
                      checked={selected.has(row.id)}
                      onCheckedChange={(on) => toggle(row.id, on === true)}
                    />
                  ),
                },
              ]
            : []),
          { key: "filename", header: "파일" },
          {
            key: "size",
            header: "크기",
            align: "right" as const,
            render: (row: MigrationBlob) => (row.declaredSize === null ? "-" : formatBytes(row.declaredSize)),
          },
          {
            key: "transferredBytes",
            header: "전송",
            align: "right" as const,
            render: (row: MigrationBlob) => formatBytes(row.transferredBytes),
          },
          { key: "status", header: "상태", render: (row: MigrationBlob) => <ItemStatusValue status={row.status} /> },
          { key: "stage", header: "단계", render: (row: MigrationBlob) => stageLabel(row.stage) },
          { key: "lastErrorCode", header: "오류 코드", render: (row: MigrationBlob) => row.lastErrorCode ?? "-" },
        ]}
        rows={list.items}
      />
      {!list.loading && list.items.length === 0 && list.error === null ? (
        <p className="migration-hint">조건에 맞는 첨부가 없습니다.</p>
      ) : null}
      <KeysetFooter
        shown={list.items.length}
        total={status === ALL ? total : deadMode ? deadCount : -1}
        unit="개"
        hasMore={list.hasMore}
        loading={list.loading}
        onMore={list.loadMore}
      />

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={
          confirm?.all
            ? `실패한 첨부 ${formatCount(deadCount)}건을 모두 다시 시도할까요?`
            : `고른 첨부 ${formatCount(confirm?.ids?.length ?? 0)}건을 다시 시도할까요?`
        }
        description="끝난 잡이면 다시 돌아갑니다. 다시 실패한 첨부는 데드레터로 남고, 모두 옮기면 잡이 완료로 바뀝니다."
        confirmLabel="재시도"
        loading={busy}
        onConfirm={() => {
          if (confirm) void retry(confirm);
        }}
      />
    </div>
  );
}
