import { ProgressBar } from "@chanho/react";
import type { MigrationJobStatusView } from "../../store/types";
import {
  formatBytes,
  formatBytesRate,
  formatCount,
  formatEta,
  formatItemsRate,
  percent,
} from "../../lib/migrationFormat";
import { isFinishedJob } from "../../lib/migrationLabels";
import { DiscoveryValue } from "./MigrationValue";

/**
 * 진행률 판 — 페이지(항목)·첨부(바이트) 두 줄 + 처리율·남은 시간. 값은 `/status` 한 응답에서만 읽는다
 * (탭 데이터와 섞지 않는다 — 서로 다른 시점의 수가 한 화면에 뜨면 "완료 12건인데 보고서는 9건"이 된다).
 *
 * 집계는 group-by라 0인 키가 없다 — 반드시 `?? 0`으로 읽는다.
 */
export function MigrationProgressPanel({ status }: { status: MigrationJobStatusView }) {
  const pagesDone = status.pages.byStatus.COMPLETED ?? 0;
  const dead = status.pages.byStatus.DEAD_LETTER ?? 0;
  const skipped = status.pages.byStatus.SKIPPED ?? 0;
  const deferred = status.pages.byStatus.DEFERRED ?? 0;
  const pagesTotal = status.pages.total;
  const blobsDone = status.blobs.byStatus.COMPLETED ?? 0;
  const blobsDead = status.blobs.byStatus.DEAD_LETTER ?? 0;
  const progress = status.progress;
  const finished = isFinishedJob(status.status);
  const failed = status.status === "FAILED";

  const extras = [
    dead > 0 ? `데드레터 ${formatCount(dead)}건` : null,
    skipped > 0 ? `건너뜀 ${formatCount(skipped)}건` : null,
    deferred > 0 ? `보류 ${formatCount(deferred)}건` : null,
  ].filter(Boolean);

  return (
    <section className="migration-progress" aria-labelledby="migration-progress-title">
      <div className="migration-progress-head">
        <h2 className="migration-section-title" id="migration-progress-title">
          진행률
        </h2>
        <span className="migration-progress-discovery">
          원본 확인 <DiscoveryValue state={status.discovery.state} />
          {status.discovery.discovered > 0 ? ` ${formatCount(status.discovery.discovered)}건` : ""}
        </span>
      </div>

      {/* 폴링마다 바뀌는 숫자 — 보조기술이 갱신을 읽도록 이 문장들만 live 영역에 둔다 */}
      <div className="migration-progress-rows" role="status" aria-live="polite">
        <div className="migration-progress-row">
          <p className="migration-progress-text">
            <span className="migration-progress-label">페이지</span>
            {formatCount(pagesDone)} / {formatCount(pagesTotal)}건 ({percent(pagesDone, pagesTotal)}%)
            {extras.length > 0 ? <span className="migration-progress-extra"> · {extras.join(" · ")}</span> : null}
          </p>
          <ProgressBar
            label="페이지 진행률"
            value={percent(pagesDone, pagesTotal)}
            variant={failed ? "danger" : finished ? "success" : "default"}
          />
        </div>
        <div className="migration-progress-row">
          <p className="migration-progress-text">
            <span className="migration-progress-label">첨부</span>
            {formatCount(blobsDone)} / {formatCount(status.blobs.total)}개 · {formatBytes(status.blobs.bytesDone)} /{" "}
            {formatBytes(status.blobs.bytesTotal)} ({percent(status.blobs.bytesDone, status.blobs.bytesTotal)}%)
            {blobsDead > 0 ? <span className="migration-progress-extra"> · 데드레터 {formatCount(blobsDead)}개</span> : null}
          </p>
          <ProgressBar
            label="첨부 바이트 진행률"
            value={percent(status.blobs.bytesDone, status.blobs.bytesTotal)}
            variant={failed ? "danger" : finished ? "success" : "default"}
          />
        </div>
      </div>

      <dl className="migration-facts migration-facts-inline">
        <div>
          <dt>처리율</dt>
          <dd>
            {progress
              ? `${formatItemsRate(progress.itemsPerSecondShort ?? progress.itemsPerSecondLong)} · ${formatBytesRate(
                  progress.bytesPerSecondShort ?? progress.bytesPerSecondLong,
                )}`
              : "첫 측정 전"}
          </dd>
        </div>
        <div>
          <dt>남은 시간</dt>
          <dd>{finished ? "끝남" : progress ? formatEta(progress.etaSeconds) : "계산 중"}</dd>
        </div>
        <div>
          <dt>이슈</dt>
          <dd>
            오류 {formatCount(status.issues.errors)} · 경고 {formatCount(status.issues.warnings)} · 안내{" "}
            {formatCount(status.issues.infos)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
