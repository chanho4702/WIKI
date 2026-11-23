import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Banner, Button, Checkbox, Modal, Select, Table, TextArea, useToast } from "@chanho/react";
import { RotateCcw, SkipForward } from "lucide-react";
import type { MigrationItem, MigrationItemSelection, MigrationItemStatus } from "../../store/types";
import { listMigrationIssues, listMigrationItems, retryMigrationItems, skipMigrationItems } from "../../store/wikiStore";
import { formatCount } from "../../lib/migrationFormat";
import { issueCodeLabel, itemStatusLabel, stageLabel } from "../../lib/migrationLabels";
import { ItemStatusValue } from "./MigrationValue";
import { KeysetFooter } from "./MigrationIssuesTab";
import { useKeysetList } from "./useKeysetList";

const PAGE = 50;
const ALL = "__all";

const STATUS_FILTERS: MigrationItemStatus[] = [
  "DEAD_LETTER",
  "RETRY_WAIT",
  "DEFERRED",
  "SKIPPED",
  "RUNNING",
  "PENDING",
  "COMPLETED",
];

/**
 * 실패 항목 탭 — 기본은 데드레터. 키셋 "더 보기"로만 읽는다(300만 항목 전량 로드 금지). 데드레터는 고른 행
 * 또는 오류 코드 일괄로 재시도·건너뛰기를 할 수 있고, 건너뛰기는 사유를 남겨야 한다(승인된 손실).
 */
export function MigrationItemsTab({
  jobId,
  targetSpaceId,
  statusTotals,
  onChanged,
}: {
  jobId: string;
  targetSpaceId: string;
  statusTotals: Record<string, number>;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<string>("DEAD_LETTER");
  const [code, setCode] = useState<string>(ALL);
  const [codes, setCodes] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [skipTarget, setSkipTarget] = useState<MigrationItemSelection | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  // 코드 필터 후보 — 오류 집계의 코드들(표본은 읽지 않는다).
  useEffect(() => {
    let alive = true;
    listMigrationIssues(jobId, { limit: 1 })
      .then((page) => alive && setCodes(page.summary.filter((r) => r.severity === "ERROR").map((r) => r.code)))
      .catch(() => alive && setCodes([]));
    return () => {
      alive = false;
    };
  }, [jobId]);

  const list = useKeysetList<MigrationItem>(`${jobId}:${status}:${code}`, async (after) =>
    listMigrationItems(jobId, {
      status: status === ALL ? undefined : (status as MigrationItemStatus),
      code: code === ALL ? undefined : code,
      after,
      limit: PAGE,
    }),
  );

  useEffect(() => setSelected(new Set()), [status, code]);

  const deadMode = status === "DEAD_LETTER";
  const total = code !== ALL ? -1 : status === ALL ? -1 : (statusTotals[status] ?? 0);

  const act = async (title: string, action: () => Promise<{ affected: number }>, done: (n: number) => string) => {
    setBusy(true);
    try {
      const result = await action();
      toast({ title: done(result.affected), appearance: "success" });
      setSelected(new Set());
      await list.reload();
      onChanged();
    } catch (e) {
      toast({ title, description: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setBusy(false);
    }
  };

  const retry = (sel: MigrationItemSelection) =>
    void act("재시도하지 못했습니다", () => retryMigrationItems(jobId, sel), (n) => `${formatCount(n)}건을 다시 시도합니다`);

  const confirmSkip = () => {
    if (!skipTarget || !reason.trim()) return;
    const target = skipTarget;
    setSkipTarget(null);
    void act(
      "건너뛰지 못했습니다",
      () => skipMigrationItems(jobId, target, reason.trim()),
      (n) => `${formatCount(n)}건을 건너뛰었습니다`,
    );
    setReason("");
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
      <div className="migration-filters">
        <Select
          label="상태"
          value={status}
          options={[
            ...STATUS_FILTERS.map((s) => ({ value: s, label: itemStatusLabel(s) })),
            { value: ALL, label: "모든 상태" },
          ]}
          onValueChange={setStatus}
        />
        <Select
          label="오류 코드"
          value={code}
          options={[{ value: ALL, label: "모든 코드" }, ...codes.map((c) => ({ value: c, label: c }))]}
          onValueChange={setCode}
        />
      </div>

      {deadMode ? (
        <div className="migration-bulk-actions">
          <Button
            size="small"
            disabled={busy || selected.size === 0}
            iconBefore={<RotateCcw size={14} aria-hidden="true" />}
            onClick={() => retry({ ids: [...selected] })}
          >
            선택 재시도{selected.size > 0 ? ` (${selected.size})` : ""}
          </Button>
          <Button
            size="small"
            variant="subtle"
            disabled={busy || selected.size === 0}
            iconBefore={<SkipForward size={14} aria-hidden="true" />}
            onClick={() => setSkipTarget({ ids: [...selected] })}
          >
            선택 건너뛰기
          </Button>
          {code !== ALL ? (
            <>
              <Button
                size="small"
                variant="subtle"
                disabled={busy}
                iconBefore={<RotateCcw size={14} aria-hidden="true" />}
                onClick={() => retry({ filter: { code, status: "DEAD_LETTER" } })}
              >
                {code} 전부 재시도
              </Button>
              <Button
                size="small"
                variant="subtle"
                disabled={busy}
                iconBefore={<SkipForward size={14} aria-hidden="true" />}
                onClick={() => setSkipTarget({ filter: { code, status: "DEAD_LETTER" } })}
              >
                {code} 전부 건너뛰기
              </Button>
            </>
          ) : null}
        </div>
      ) : null}

      {list.error !== null ? <Banner variant="danger">항목을 불러오지 못했습니다: {list.error}</Banner> : null}

      <Table
        aria-label="이관 항목"
        density="compact"
        loading={list.loading && list.items.length === 0}
        loadingLabel="항목 불러오는 중"
        columns={[
          ...(deadMode
            ? [
                {
                  key: "select",
                  header: "선택",
                  ariaLabel: "선택",
                  adjustable: false,
                  width: "56px",
                  render: (row: MigrationItem) => (
                    <Checkbox
                      label={`${row.externalObjectId} 선택`}
                      labelHidden
                      checked={selected.has(row.id)}
                      onCheckedChange={(on) => toggle(row.id, on === true)}
                    />
                  ),
                },
              ]
            : []),
          { key: "externalObjectId", header: "원본 항목" },
          { key: "status", header: "상태", render: (row: MigrationItem) => <ItemStatusValue status={row.status} /> },
          { key: "stage", header: "단계", render: (row: MigrationItem) => stageLabel(row.stage) },
          {
            key: "lastErrorCode",
            header: "오류 코드",
            render: (row: MigrationItem) =>
              row.lastErrorCode ? (
                <span title={issueCodeLabel(row.lastErrorCode) || undefined}>{row.lastErrorCode}</span>
              ) : (
                "-"
              ),
          },
          { key: "retryCount", header: "시도", align: "right" as const },
          {
            key: "targetPageId",
            header: "옮긴 문서",
            render: (row: MigrationItem) =>
              row.targetPageId ? <Link to={`/spaces/${targetSpaceId}/pages/${row.targetPageId}`}>열기</Link> : "-",
          },
        ]}
        rows={list.items}
      />
      {!list.loading && list.items.length === 0 && list.error === null ? (
        <p className="migration-hint">조건에 맞는 항목이 없습니다.</p>
      ) : null}
      <KeysetFooter shown={list.items.length} total={total} unit="건" hasMore={list.hasMore} loading={list.loading} onMore={list.loadMore} />

      <Modal
        open={skipTarget !== null}
        onOpenChange={(open) => {
          if (!open) setSkipTarget(null);
        }}
        title="항목 건너뛰기"
        description="건너뛴 항목은 옮기지 않은 채 '승인된 손실'로 남습니다. 대조 리포트와 감사에 사유가 함께 남습니다."
      >
        <div className="migration-modal-body">
          <TextArea label="사유" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="migration-modal-actions">
            <Button variant="subtle" onClick={() => setSkipTarget(null)}>
              닫기
            </Button>
            <Button disabled={!reason.trim()} onClick={confirmSkip}>
              건너뛰기
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

