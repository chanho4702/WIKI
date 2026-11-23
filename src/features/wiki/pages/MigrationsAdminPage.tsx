import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button, EmptyState, Table } from "@chanho/react";
import { DatabaseBackup, Plus } from "lucide-react";
import { SettingsHeader } from "../components/SettingsItem";
import type { MigrationJobSummary, Space } from "../store/types";
import { listMigrationJobs, listSpaces } from "../store/wikiStore";
import { modeLabel } from "../lib/migrationLabels";
import { formatCount, formatDateTime } from "../lib/migrationFormat";
import { SettingsSkeleton } from "../components/WikiSkeleton";
import { JobStatusValue, ProviderValue } from "../components/migration/MigrationValue";

/**
 * 마이그레이션 목록(`/admin/migrations`, M1 → WIKI-2) — 전역 관리자 전용.
 *
 * 권한 판정은 서버가 한다: 잡 목록이 403이면 스토어가 null을 준다. 검색 색인 관리와 같은 방식으로
 * 화면이 스스로 "관리할 수 없습니다"를 보여준다 — 메뉴에서 감춰도 주소를 직접 치는 사람이 있다.
 * 새 잡은 마법사(`/admin/migrations/new`)에서 만든다 — 원본 종류가 다섯이라 한 폼에 다 담으면 고를 때마다
 * 칸이 바뀌어 읽히지 않는다.
 */
export function MigrationsAdminPage() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<MigrationJobSummary[] | null | "denied">(null);
  const [spaces, setSpaces] = useState<Space[]>([]);

  const reload = useCallback(async () => {
    try {
      const found = await listMigrationJobs();
      setJobs(found ?? "denied");
    } catch {
      setJobs("denied");
    }
  }, []);

  useEffect(() => {
    void reload();
    void listSpaces()
      .then(setSpaces)
      .catch(() => setSpaces([]));
  }, [reload]);

  if (jobs === null) {
    return <SettingsSkeleton label="마이그레이션 목록 불러오는 중" lines={6} />;
  }

  if (jobs === "denied") {
    return (
      <div className="space-settings">
        <EmptyState title="마이그레이션을 관리할 수 없습니다" description="전역 관리자만 볼 수 있는 화면입니다." />
      </div>
    );
  }

  const spaceName = (id: string) => spaces.find((s) => s.id === id)?.name ?? `스페이스 #${id}`;

  return (
    <div className="space-settings migration-wide">
      <SettingsHeader
        icon={<DatabaseBackup size={20} aria-hidden="true" />}
        title="마이그레이션"
        description="컨플루언스(Data Center·XML 백업·Cloud 백업)와 노션(HTML 내보내기·API)의 문서를 이 위키로 옮깁니다."
        action={
          <Button iconBefore={<Plus size={16} aria-hidden="true" />} onClick={() => navigate("/admin/migrations/new")}>
            새 마이그레이션
          </Button>
        }
      />

      <div className="space-settings-form">
        <h2 className="migration-section-title">잡 목록</h2>
        {jobs.length === 0 ? (
          <EmptyState
            title="아직 마이그레이션이 없습니다"
            description="새 마이그레이션에서 원본과 대상을 정해 시험 실행부터 해 보세요."
          />
        ) : (
          <Table
            aria-label="마이그레이션 잡"
            onRowClick={(row) => navigate(`/admin/migrations/${row.id}`)}
            columns={[
              { key: "provider", header: "원본 종류", render: (row) => <ProviderValue provider={row.provider} /> },
              { key: "sourceSpaceKey", header: "원본 스페이스" },
              { key: "target", header: "대상 스페이스", render: (row) => spaceName(row.targetSpaceId) },
              { key: "mode", header: "모드", render: (row) => modeLabel(row.mode) },
              { key: "status", header: "상태", render: (row) => <JobStatusValue status={row.status} /> },
              {
                key: "discoveredCount",
                header: "발견",
                align: "right",
                render: (row) => `${formatCount(row.discoveredCount)}건`,
              },
              { key: "createdAt", header: "만든 시각", render: (row) => formatDateTime(row.createdAt) },
            ]}
            rows={jobs.map((job) => ({ ...job, sourceSpaceKey: job.sourceSpaceKey ?? "-" }))}
          />
        )}
      </div>
    </div>
  );
}
