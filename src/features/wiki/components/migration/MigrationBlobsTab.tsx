import { useState } from "react";
import { Banner, Select, Table } from "@chanho/react";
import type { MigrationBlob, MigrationItemStatus } from "../../store/types";
import { listMigrationBlobs } from "../../store/wikiStore";
import { formatBytes } from "../../lib/migrationFormat";
import { itemStatusLabel, stageLabel } from "../../lib/migrationLabels";
import { ItemStatusValue } from "./MigrationValue";
import { KeysetFooter } from "./MigrationIssuesTab";
import { useKeysetList } from "./useKeysetList";

const ALL = "__all";
const FILTERS: MigrationItemStatus[] = ["DEAD_LETTER", "RETRY_WAIT", "DEFERRED", "RUNNING", "PENDING", "COMPLETED"];

/** 첨부 원장 — 2,000만 행이라 키셋으로만 읽는다. 원본 위치(locator)는 서버가 싣지 않는다. */
export function MigrationBlobsTab({ jobId, total }: { jobId: string; total: number }) {
  const [status, setStatus] = useState<string>(ALL);
  const list = useKeysetList<MigrationBlob>(`${jobId}:${status}`, (after) =>
    listMigrationBlobs(jobId, { status: status === ALL ? undefined : (status as MigrationItemStatus), after, limit: 50 }),
  );
  return (
    <div className="migration-tab">
      <div className="migration-filters">
        <Select
          label="상태"
          value={status}
          options={[{ value: ALL, label: "모든 상태" }, ...FILTERS.map((s) => ({ value: s, label: itemStatusLabel(s) }))]}
          onValueChange={setStatus}
        />
      </div>
      {list.error !== null ? <Banner variant="danger">첨부를 불러오지 못했습니다: {list.error}</Banner> : null}
      <Table
        aria-label="첨부 원장"
        density="compact"
        loading={list.loading && list.items.length === 0}
        loadingLabel="첨부 불러오는 중"
        columns={[
          { key: "filename", header: "파일" },
          {
            key: "size",
            header: "크기",
            align: "right",
            render: (row) => (row.declaredSize === null ? "-" : formatBytes(row.declaredSize)),
          },
          {
            key: "transferredBytes",
            header: "전송",
            align: "right",
            render: (row) => formatBytes(row.transferredBytes),
          },
          { key: "status", header: "상태", render: (row) => <ItemStatusValue status={row.status} /> },
          { key: "stage", header: "단계", render: (row) => stageLabel(row.stage) },
          { key: "lastErrorCode", header: "오류 코드", render: (row) => row.lastErrorCode ?? "-" },
        ]}
        rows={list.items}
      />
      <KeysetFooter
        shown={list.items.length}
        total={status === ALL ? total : -1}
        unit="개"
        hasMore={list.hasMore}
        loading={list.loading}
        onMore={list.loadMore}
      />
    </div>
  );
}
