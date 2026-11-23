import { useEffect, useState } from "react";
import { Banner, Button, EmptyState, Table } from "@chanho/react";
import { ListFilter } from "lucide-react";
import type { MigrationIssueCount, MigrationIssueSample } from "../../store/types";
import { listMigrationIssues } from "../../store/wikiStore";
import { formatCount, formatDateTime } from "../../lib/migrationFormat";
import { issueCodeLabel, severityRank } from "../../lib/migrationLabels";
import { SeverityValue } from "./MigrationValue";
import { useKeysetList } from "./useKeysetList";

const SAMPLE_PAGE = 50;

/**
 * 이슈 탭 — 코드별 집계를 먼저 보이고, 코드를 고르면 그 코드의 표본만 키셋으로 읽는다. 표본은 서버가
 * (잡, 심각도, 코드)마다 상한까지만 저장한다 — 건수는 total, 표본 수는 rows, 넘친 수는 overflow로 따로 말한다.
 */
export function MigrationIssuesTab({ jobId }: { jobId: string }) {
  const [summary, setSummary] = useState<MigrationIssueCount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listMigrationIssues(jobId, { limit: 1 })
      .then((page) => {
        if (!alive) return;
        setSummary(
          [...page.summary].sort(
            (a, b) => severityRank(a.severity) - severityRank(b.severity) || b.total - a.total || a.code.localeCompare(b.code),
          ),
        );
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [jobId]);

  if (error !== null) return <Banner variant="danger">이슈를 불러오지 못했습니다: {error}</Banner>;
  if (summary === null) {
    return (
      <Table
        aria-label="이슈 집계"
        loading
        loadingLabel="이슈 집계 불러오는 중"
        columns={[
          { key: "severity", header: "심각도" },
          { key: "code", header: "코드" },
          { key: "total", header: "건수" },
        ]}
        rows={[]}
      />
    );
  }
  if (summary.length === 0) {
    return <EmptyState title="보고된 이슈가 없습니다" description="항목이 처리되면 손실·경고가 코드별로 모입니다." />;
  }

  const selected = summary.find((row) => row.code === code) ?? null;

  return (
    <div className="migration-tab">
      <Table
        aria-label="이슈 집계"
        columns={[
          { key: "severity", header: "심각도", render: (row) => <SeverityValue severity={row.severity} /> },
          { key: "code", header: "코드" },
          // 코드는 그대로 두고 설명을 옆에 붙인다 — 로그·계약 문서와 같은 말로 검색할 수 있어야 한다.
          { key: "meaning", header: "설명" },
          { key: "total", header: "건수", align: "right", render: (row) => `${formatCount(row.total)}건` },
          {
            key: "action",
            header: "표본",
            ariaLabel: "표본",
            render: (row) => (
              <Button
                size="small"
                variant={row.code === code ? "primary" : "subtle"}
                iconBefore={<ListFilter size={14} aria-hidden="true" />}
                aria-label={`${row.code} 표본 보기`}
                onClick={() => setCode(row.code)}
              >
                {formatCount(row.rows)}건 보기
              </Button>
            ),
          },
        ]}
        rows={summary.map((row) => ({ ...row, id: `${row.severity}:${row.code}`, meaning: issueCodeLabel(row.code) || "-" }))}
      />
      {selected ? <IssueSamples key={selected.code} jobId={jobId} issue={selected} /> : null}
    </div>
  );
}

function IssueSamples({ jobId, issue }: { jobId: string; issue: MigrationIssueCount }) {
  const list = useKeysetList<MigrationIssueSample>(`${jobId}:${issue.code}`, async (after) => {
    const page = await listMigrationIssues(jobId, { code: issue.code, after, limit: SAMPLE_PAGE });
    return { items: page.samples, nextAfter: page.nextAfter };
  });
  return (
    <section className="migration-samples" aria-labelledby="migration-samples-title">
      <h3 className="migration-count-title" id="migration-samples-title">
        {issue.code} 표본
      </h3>
      {issue.overflow > 0 ? (
        <p className="migration-hint">
          표본은 코드마다 {formatCount(issue.rows)}건까지만 저장합니다 — 나머지 {formatCount(issue.overflow)}건은 수만
          셉니다.
        </p>
      ) : null}
      {list.error !== null ? <Banner variant="danger">표본을 불러오지 못했습니다: {list.error}</Banner> : null}
      <Table
        aria-label={`${issue.code} 표본`}
        density="compact"
        loading={list.loading && list.items.length === 0}
        columns={[
          { key: "sourcePath", header: "위치" },
          { key: "itemId", header: "항목" },
          { key: "occurrences", header: "발생", align: "right", render: (row) => `${formatCount(row.occurrences)}회` },
          { key: "createdAt", header: "기록 시각", render: (row) => formatDateTime(row.createdAt) },
        ]}
        rows={list.items.map((s) => ({ ...s, itemId: s.itemId ?? "-" }))}
      />
      <KeysetFooter shown={list.items.length} total={issue.rows} unit="건" hasMore={list.hasMore} loading={list.loading} onMore={list.loadMore} />
    </section>
  );
}

/** "n건 중 m건 표시 · 더 보기" — total을 모르면(-1) 표시한 수만 말한다. */
export function KeysetFooter({
  shown,
  total,
  unit,
  hasMore,
  loading,
  onMore,
}: {
  shown: number;
  total: number;
  unit: string;
  hasMore: boolean;
  loading: boolean;
  onMore: () => void;
}) {
  return (
    <div className="migration-keyset-footer">
      <span className="migration-hint">
        {total >= 0 ? `${formatCount(total)}${unit} 중 ${formatCount(shown)}${unit} 표시` : `${formatCount(shown)}${unit} 표시`}
      </span>
      {hasMore ? (
        <Button size="small" variant="subtle" loading={loading} onClick={onMore}>
          더 보기
        </Button>
      ) : null}
    </div>
  );
}
