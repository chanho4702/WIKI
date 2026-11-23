import { useEffect, useState, type ReactNode } from "react";
import { Banner, Button, Checkbox, Radio, RadioGroup, Table } from "@chanho/react";
import { ChevronRight, FileArchive, Folder, HardDrive } from "lucide-react";
import type { MigrationArchiveEntry, MigrationArchiveListing } from "../../store/types";
import { listMigrationArchives } from "../../store/wikiStore";
import { formatBytes, formatDateTime } from "../../lib/migrationFormat";

/**
 * 서버 원본 디렉터리(`MIGRATION_SOURCE_DIR`) 브라우저 — 2TB 아카이브는 브라우저로 올리지 않는다(AC-F.2).
 * 설치 담당이 서버에 마운트한 zip을 고른다. 노션 멀티파트는 여러 파트를 함께 고른다(multiple).
 */
export function ArchiveBrowser({
  initialPath,
  multiple,
  selected,
  onSelect,
}: {
  initialPath: string;
  multiple: boolean;
  selected: MigrationArchiveEntry[];
  onSelect: (entries: MigrationArchiveEntry[]) => void;
}) {
  const [path, setPath] = useState(initialPath);
  const [listing, setListing] = useState<MigrationArchiveListing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setListing(null);
    setError(null);
    listMigrationArchives(path)
      .then((l) => alive && setListing(l))
      .catch((e: unknown) => {
        if (!alive) return;
        // 기본 폴더가 없는 설치도 있다 — 루트로 물러나 다시 보인다.
        if (path !== "") setPath("");
        else setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [path]);

  const crumbs = path === "" ? [] : path.split("/");
  const isSelected = (e: MigrationArchiveEntry) => selected.some((s) => s.path === e.path);
  const toggle = (e: MigrationArchiveEntry, on: boolean) =>
    onSelect(on ? [...selected.filter((s) => s.path !== e.path), e] : selected.filter((s) => s.path !== e.path));

  if (error !== null) return <Banner variant="danger">원본 디렉터리를 읽지 못했습니다: {error}</Banner>;
  if (listing && !listing.rootConfigured) {
    return (
      <Banner variant="warning">
        서버에 원본 디렉터리(MIGRATION_SOURCE_DIR)가 설정되지 않았습니다 — 운영 담당에게 백업 파일을 마운트해 달라고
        요청하세요.
      </Banner>
    );
  }

  const files = (listing?.entries ?? []).filter((e) => e.type === "FILE");
  // 단일 선택은 표 전체를 RadioGroup으로 감싸 행 안의 라디오끼리 화살표 키로 오간다.
  const wrapRadio = (table: ReactNode) =>
    multiple ? (
      table
    ) : (
      <RadioGroup
        aria-label="원본 zip"
        value={selected[0]?.path ?? ""}
        onValueChange={(value: string) => {
          const found = files.find((f) => f.path === value);
          if (found) onSelect([found]);
        }}
      >
        {table}
      </RadioGroup>
    );

  return (
    <div className="migration-browser">
      <nav className="migration-browser-crumbs" aria-label="원본 디렉터리 경로">
        <Button size="small" variant="ghost" iconBefore={<HardDrive size={14} aria-hidden="true" />} onClick={() => setPath("")}>
          원본 디렉터리
        </Button>
        {crumbs.map((name, i) => (
          <span key={`${i}-${name}`} className="migration-browser-crumb">
            <ChevronRight size={14} aria-hidden="true" />
            <Button size="small" variant="ghost" onClick={() => setPath(crumbs.slice(0, i + 1).join("/"))}>
              {name}
            </Button>
          </span>
        ))}
      </nav>
      {wrapRadio(
      <Table
        aria-label="원본 파일"
        density="compact"
        loading={listing === null}
        loadingLabel="원본 디렉터리 읽는 중"
        columns={[
          {
            key: "name",
            header: "이름",
            render: (row) =>
              row.type === "DIRECTORY" ? (
                <Button
                  size="small"
                  variant="ghost"
                  iconBefore={<Folder size={14} aria-hidden="true" />}
                  onClick={() => setPath(row.path)}
                >
                  {row.name}
                </Button>
              ) : multiple ? (
                <Checkbox
                  label={
                    <span className="migration-inline-value">
                      <FileArchive size={14} aria-hidden="true" />
                      {row.name}
                    </span>
                  }
                  checked={isSelected(row)}
                  onCheckedChange={(on) => toggle(row, on === true)}
                />
              ) : (
                <Radio
                  value={row.path}
                  label={
                    <span className="migration-inline-value">
                      <FileArchive size={14} aria-hidden="true" />
                      {row.name}
                    </span>
                  }
                />
              ),
          },
          { key: "size", header: "크기", align: "right", render: (row) => (row.sizeBytes === null ? "-" : formatBytes(row.sizeBytes)) },
          { key: "modifiedAt", header: "수정 시각", render: (row) => formatDateTime(row.modifiedAt) },
        ]}
        rows={(listing?.entries ?? []).map((e) => ({ ...e, id: e.path }))}
      />,
      )}
      {listing?.truncated ? <p className="migration-hint">항목이 많아 앞 1,000개만 보입니다.</p> : null}
    </div>
  );
}
