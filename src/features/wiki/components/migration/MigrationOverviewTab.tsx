import { ProgressBar, Table } from "@chanho/react";
import type { MigrationJob, MigrationJobStatusView, MigrationTrackCounts } from "../../store/types";
import { formatBytes, formatCount, percent } from "../../lib/migrationFormat";
import { stageLabel } from "../../lib/migrationLabels";
import { ItemStatusValue, ProviderValue } from "./MigrationValue";

/** 0인 키는 오지 않는다 — 값이 있는 칸만 늘어놓아야 어디서 막혔는지가 묻히지 않는다. */
function rowsOf(counts: Record<string, number>) {
  return Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([key, n]) => ({ id: key, key, n }));
}

function TrackTable({ title, track, unit }: { title: string; track: MigrationTrackCounts; unit: string }) {
  const statusRows = rowsOf(track.byStatus);
  const stageRows = rowsOf(track.byStage);
  return (
    <div className="migration-track">
      <h3 className="migration-count-title">{title}</h3>
      {statusRows.length === 0 ? (
        <p className="migration-hint">아직 집계가 없습니다.</p>
      ) : (
        <div className="migration-track-tables">
          <Table
            aria-label={`${title} 상태별`}
            density="compact"
            columns={[
              { key: "key", header: "상태", render: (row) => <ItemStatusValue status={row.key} /> },
              { key: "n", header: "수", align: "right", render: (row) => `${formatCount(row.n)}${unit}` },
            ]}
            rows={statusRows}
          />
          <Table
            aria-label={`${title} 단계별`}
            density="compact"
            columns={[
              { key: "key", header: "단계", render: (row) => stageLabel(row.key) },
              { key: "n", header: "수", align: "right", render: (row) => `${formatCount(row.n)}${unit}` },
            ]}
            rows={stageRows}
          />
        </div>
      )}
    </div>
  );
}

export function MigrationOverviewTab({ job, status }: { job: MigrationJob; status: MigrationJobStatusView }) {
  const staging = status.staging;
  return (
    <div className="migration-tab">
      <dl className="migration-facts">
        <div>
          <dt>원본 종류</dt>
          <dd>
            <ProviderValue provider={job.provider} />
          </dd>
        </div>
        {job.source ? (
          <>
            <div>
              <dt>주소</dt>
              <dd>{job.source.baseUrl}</dd>
            </div>
            <div>
              <dt>스페이스</dt>
              <dd>
                {job.source.spaceKey}
                {job.source.spaceName ? ` · ${job.source.spaceName}` : ""}
              </dd>
            </div>
          </>
        ) : null}
        {job.location ? (
          <div>
            <dt>위치</dt>
            <dd>{job.location.kind === "S3" ? job.location.uri : `서버 경로 ${job.location.path ?? "-"}`}</dd>
          </div>
        ) : null}
        {job.sourceInstanceId ? (
          <div>
            <dt>원본 식별자</dt>
            <dd>{job.sourceInstanceId}</dd>
          </div>
        ) : null}
        {job.options?.historyVersions !== undefined ? (
          <div>
            <dt>이력 판 수</dt>
            <dd>최근 {job.options.historyVersions}판</dd>
          </div>
        ) : null}
        {job.options?.propagateDeletes ? (
          <div>
            <dt>원본 삭제</dt>
            <dd>{job.options.propagateDeletes === "TRASH" ? "승인 후 위키 휴지통으로" : "보고만"}</dd>
          </div>
        ) : null}
      </dl>

      <div className="migration-count-groups">
        <TrackTable title="페이지" track={status.pages} unit="건" />
        <TrackTable title="첨부" track={status.blobs} unit="개" />
      </div>

      {staging ? (
        <div className="migration-staging">
          <h3 className="migration-count-title">스테이징 볼륨</h3>
          <p className="migration-hint">
            사용 {formatBytes(staging.usedBytes)} / 상한 {formatBytes(staging.limitBytes)} · 디스크 여유{" "}
            {formatBytes(staging.freeBytes)}
            {staging.acceptingBytes ? "" : " · 첨부 전송을 잠시 멈췄습니다"}
          </p>
          <ProgressBar
            label="스테이징 사용량"
            value={percent(staging.usedBytes, staging.limitBytes)}
            variant={staging.acceptingBytes ? "default" : "danger"}
          />
        </div>
      ) : null}
    </div>
  );
}
