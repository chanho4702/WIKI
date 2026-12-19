import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  EmptyState,
  Lozenge,
  Table,
  useToast,
} from "@chanho/react";
import { CircleCheck, Download, OctagonX, RefreshCw } from "lucide-react";
import type { MigrationReconciliation } from "../../store/types";
import {
  downloadMigrationReconciliationCsv,
  getMigrationReconciliation,
} from "../../store/wikiStore";
import {
  formatBytes,
  formatCount,
  formatDateTime,
  formatSignedBytes,
} from "../../lib/migrationFormat";
import { metricLabel } from "../../lib/migrationLabels";

/**
 * 대조 리포트(W5) — 원본 인벤토리 / 원장(완료·데드레터·건너뜀) / 위키 실측의 3열 대조. 차이가 이슈 합계로
 * 설명되지 않으면 RECONCILIATION_GAP이다. 끝난 잡에서만 서버가 만든다(그 전에는 409 문구를 그대로 보인다).
 * 서버는 비동기로 계산한다 — RUNNING이면 이 탭이 열려 있는 동안만 몇 초마다 다시 묻고, READY에서 멈춘다.
 * CSV는 READY일 때만 받는다. 차이의 대상(객체)은 이슈 탭의 RECONCILIATION_GAP 표본으로 본다.
 */

const RECON_POLL_MS = 3000;
export function MigrationReconciliationTab({
  jobId,
  finished,
}: {
  jobId: string;
  finished: boolean;
}) {
  const toast = useToast();
  const [recon, setRecon] = useState<MigrationReconciliation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!finished) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (refresh: boolean) =>
      getMigrationReconciliation(jobId, { refresh })
        .then((r) => {
          if (!alive) return;
          setRecon(r);
          setError(null);
          if (r.status === "RUNNING")
            timer = setTimeout(() => void load(false), RECON_POLL_MS);
        })
        .catch(
          (e: unknown) =>
            alive && setError(e instanceof Error ? e.message : String(e)),
        );
    void load(refreshKey > 0);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [jobId, finished, refreshKey]);

  if (!finished) {
    return (
      <EmptyState
        title="아직 대조할 수 없습니다"
        description="잡이 끝나면 원본·원장·위키 수를 대조합니다."
      />
    );
  }
  if (error !== null)
    return (
      <Banner variant="danger">대조 리포트를 만들지 못했습니다: {error}</Banner>
    );
  if (recon !== null && recon.status === "FAILED") {
    return (
      <Banner
        variant="danger"
        action={{
          label: "다시 계산",
          onClick: () => setRefreshKey((k) => k + 1),
        }}
      >
        대조 계산이 실패했습니다{recon.error ? `: ${recon.error}` : ""}
      </Banner>
    );
  }
  if (recon === null || recon.status === "RUNNING") {
    return (
      <Table
        aria-label="대조 리포트"
        loading
        loadingLabel="대조 리포트 계산 중"
        columns={[
          { key: "metric", header: "구분" },
          { key: "source", header: "원본" },
          { key: "wiki", header: "위키 실측" },
        ]}
        rows={[]}
      />
    );
  }

  const download = async () => {
    setDownloading(true);
    try {
      const file = await downloadMigrationReconciliationCsv(jobId);
      // 엑셀이 한글을 깨지 않게 BOM을 붙인다(서버 본문이 이미 BOM이면 그대로).
      const content = file.content.startsWith("\uFEFF")
        ? file.content
        : `\uFEFF${file.content}`;
      if (typeof URL.createObjectURL === "function") {
        const url = URL.createObjectURL(
          new Blob([content], { type: "text/csv;charset=utf-8" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = file.filename;
        a.click();
        URL.revokeObjectURL(url);
      }
      toast({
        title: `${file.filename}을 내려받았습니다`,
        appearance: "success",
      });
    } catch (e) {
      toast({
        title: "CSV를 내려받지 못했습니다",
        description: e instanceof Error ? e.message : String(e),
        appearance: "danger",
      });
    } finally {
      setDownloading(false);
    }
  };

  const fmt = (metric: string, n: number | null) =>
    n === null
      ? "쓰지 않음"
      : metric === "BYTES"
        ? formatBytes(n)
        : formatCount(n);
  // 차이는 부호가 뜻이다(음수 = 위키가 원본보다 많다) — formatBytes는 0 이하를 0B로 접는다.
  const fmtGap = (metric: string, n: number) => (metric === "BYTES" ? formatSignedBytes(n) : formatCount(n));

  return (
    <div className="migration-tab">
      {recon.explained ? (
        <Banner variant="info">
          원본·원장·위키 수가 일치합니다(차이는 모두 이슈로 설명됩니다).
        </Banner>
      ) : (
        <Banner variant="danger">
          설명되지 않은 차이 {formatCount(recon.gapCount)}건(RECONCILIATION_GAP)
          — 이슈 탭과 CSV에서 대상을 확인하세요.
        </Banner>
      )}
      <Table
        aria-label="대조 리포트"
        columns={[
          {
            key: "metric",
            header: "구분",
            render: (row) => metricLabel(row.metric),
          },
          {
            key: "source",
            header: "원본",
            align: "right",
            render: (row) => fmt(row.metric, row.source),
          },
          {
            key: "ledgerDone",
            header: "원장 완료",
            align: "right",
            render: (row) => fmt(row.metric, row.ledgerDone),
          },
          {
            key: "ledgerDeadLetter",
            header: "데드레터",
            align: "right",
            render: (row) => fmt(row.metric, row.ledgerDeadLetter),
          },
          {
            key: "ledgerSkipped",
            header: "건너뜀",
            align: "right",
            render: (row) => fmt(row.metric, row.ledgerSkipped),
          },
          {
            key: "wiki",
            header: "위키 실측",
            align: "right",
            render: (row) => fmt(row.metric, row.wiki),
          },
          {
            key: "gap",
            header: "차이",
            align: "right",
            render: (row) =>
              row.gap === 0 ? (
                <Lozenge appearance="success" className="migration-value">
                  <CircleCheck size={14} aria-hidden="true" />
                  일치
                </Lozenge>
              ) : (
                <Lozenge appearance="danger" className="migration-value">
                  <OctagonX size={14} aria-hidden="true" />
                  {fmtGap(row.metric, row.gap)}
                </Lozenge>
              ),
          },
        ]}
        rows={recon.rows.map((row) => ({ ...row, id: row.metric }))}
      />
      <div className="migration-keyset-footer">
        <span className="migration-hint">
          만든 시각 {formatDateTime(recon.generatedAt)}
        </span>
        <div className="migration-bulk-actions">
          <Button
            size="small"
            variant="subtle"
            iconBefore={<RefreshCw size={14} aria-hidden="true" />}
            onClick={() => {
              setRecon(null);
              setRefreshKey((k) => k + 1);
            }}
          >
            다시 계산
          </Button>
          <Button
            size="small"
            variant="subtle"
            loading={downloading}
            iconBefore={<Download size={14} aria-hidden="true" />}
            onClick={() => void download()}
          >
            CSV 내려받기
          </Button>
        </div>
      </div>
    </div>
  );
}
