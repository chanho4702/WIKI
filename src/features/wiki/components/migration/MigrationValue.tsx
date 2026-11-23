import type { ReactNode } from "react";
import { Lozenge } from "@chanho/react";
import {
  Ban,
  CircleCheck,
  CircleAlert,
  CircleDashed,
  Clock,
  Cloud,
  Database,
  FileArchive,
  FolderArchive,
  Hourglass,
  Info,
  Loader,
  OctagonX,
  Pause,
  Plug,
  RotateCcw,
  Server,
  SkipForward,
  Trash2,
  TriangleAlert,
  CircleX,
} from "lucide-react";
import {
  checkLevelAppearance,
  checkLevelLabel,
  deleteStatusLabel,
  discoveryLabel,
  itemStatusAppearance,
  itemStatusLabel,
  jobStatusAppearance,
  jobStatusLabel,
  providerLabel,
  runTypeLabel,
  severityAppearance,
  severityLabel,
  sourceKindLabel,
  type Appearance,
  type MigrationSourceKind,
} from "../../lib/migrationLabels";

/**
 * 이관 화면의 값 표시 — **아이콘 + 텍스트**(텍스트만 금지, 2026-09-06 규칙). 색만으로 뜻을 전하지 않도록
 * 상태마다 모양이 다른 아이콘을 짝짓는다. 아이콘은 장식이라 보조기술에서 숨기고 이름은 텍스트가 맡는다.
 */

const ICON = 14;

function ValueLozenge({ appearance, icon, label }: { appearance: Appearance; icon: ReactNode; label: string }) {
  return (
    <Lozenge appearance={appearance} className="migration-value">
      {icon}
      {label}
    </Lozenge>
  );
}

const JOB_ICON: Record<string, ReactNode> = {
  PENDING: <Clock size={ICON} aria-hidden="true" />,
  RUNNING: <Loader size={ICON} aria-hidden="true" />,
  PAUSED: <Pause size={ICON} aria-hidden="true" />,
  COMPLETED: <CircleCheck size={ICON} aria-hidden="true" />,
  COMPLETED_WITH_WARNINGS: <TriangleAlert size={ICON} aria-hidden="true" />,
  FAILED: <CircleX size={ICON} aria-hidden="true" />,
  CANCELLED: <Ban size={ICON} aria-hidden="true" />,
};

export function JobStatusValue({ status }: { status: string }) {
  return (
    <ValueLozenge
      appearance={jobStatusAppearance(status)}
      icon={JOB_ICON[status] ?? <CircleDashed size={ICON} aria-hidden="true" />}
      label={jobStatusLabel(status)}
    />
  );
}

const ITEM_ICON: Record<string, ReactNode> = {
  PENDING: <Clock size={ICON} aria-hidden="true" />,
  RUNNING: <Loader size={ICON} aria-hidden="true" />,
  RETRY_WAIT: <RotateCcw size={ICON} aria-hidden="true" />,
  DEFERRED: <Hourglass size={ICON} aria-hidden="true" />,
  COMPLETED: <CircleCheck size={ICON} aria-hidden="true" />,
  DEAD_LETTER: <OctagonX size={ICON} aria-hidden="true" />,
  SKIPPED: <SkipForward size={ICON} aria-hidden="true" />,
};

export function ItemStatusValue({ status }: { status: string }) {
  return (
    <ValueLozenge
      appearance={itemStatusAppearance(status)}
      icon={ITEM_ICON[status] ?? <CircleDashed size={ICON} aria-hidden="true" />}
      label={itemStatusLabel(status)}
    />
  );
}

const SEVERITY_ICON: Record<string, ReactNode> = {
  ERROR: <CircleX size={ICON} aria-hidden="true" />,
  WARNING: <TriangleAlert size={ICON} aria-hidden="true" />,
  INFO: <Info size={ICON} aria-hidden="true" />,
};

export function SeverityValue({ severity }: { severity: string }) {
  return (
    <ValueLozenge
      appearance={severityAppearance(severity)}
      icon={SEVERITY_ICON[severity] ?? <Info size={ICON} aria-hidden="true" />}
      label={severityLabel(severity)}
    />
  );
}

const CHECK_ICON: Record<string, ReactNode> = {
  OK: <CircleCheck size={ICON} aria-hidden="true" />,
  INFO: <Info size={ICON} aria-hidden="true" />,
  WARN: <TriangleAlert size={ICON} aria-hidden="true" />,
  BLOCK: <OctagonX size={ICON} aria-hidden="true" />,
};

export function CheckLevelValue({ level }: { level: string }) {
  return (
    <ValueLozenge
      appearance={checkLevelAppearance(level)}
      icon={CHECK_ICON[level] ?? <Info size={ICON} aria-hidden="true" />}
      label={checkLevelLabel(level)}
    />
  );
}

const DELETE_ICON: Record<string, ReactNode> = {
  PENDING: <Clock size={ICON} aria-hidden="true" />,
  APPROVED: <CircleCheck size={ICON} aria-hidden="true" />,
  TRASHED: <Trash2 size={ICON} aria-hidden="true" />,
  REJECTED: <Ban size={ICON} aria-hidden="true" />,
  RESTORED: <RotateCcw size={ICON} aria-hidden="true" />,
};

export function DeleteStatusValue({ status }: { status: string }) {
  return (
    <ValueLozenge
      appearance={status === "TRASHED" ? "success" : status === "PENDING" ? "warning" : "neutral"}
      icon={DELETE_ICON[status] ?? <CircleDashed size={ICON} aria-hidden="true" />}
      label={deleteStatusLabel(status)}
    />
  );
}

export function DiscoveryValue({ state }: { state: string }) {
  const icon =
    state === "RUNNING" ? (
      <Loader size={ICON} aria-hidden="true" />
    ) : state === "DONE" ? (
      <CircleCheck size={ICON} aria-hidden="true" />
    ) : state === "FAILED" ? (
      <CircleX size={ICON} aria-hidden="true" />
    ) : (
      <CircleDashed size={ICON} aria-hidden="true" />
    );
  const appearance: Appearance =
    state === "RUNNING" ? "info" : state === "DONE" ? "success" : state === "FAILED" ? "danger" : "neutral";
  return <ValueLozenge appearance={appearance} icon={icon} label={discoveryLabel(state)} />;
}

export function RunTypeValue({ type }: { type: string }) {
  return (
    <span className="migration-inline-value">
      {type === "DELTA" ? <RotateCcw size={ICON} aria-hidden="true" /> : <Database size={ICON} aria-hidden="true" />}
      {runTypeLabel(type)}
    </span>
  );
}

/** 공급자·원본 종류 아이콘 — 서버 DB(REST), 백업 zip, 노션 내보내기, 노션 API. */
export function sourceKindIcon(kind: MigrationSourceKind, size = 16): ReactNode {
  switch (kind) {
    case "CONFLUENCE_DC":
      return <Server size={size} aria-hidden="true" />;
    case "CONFLUENCE_XML":
      return <FileArchive size={size} aria-hidden="true" />;
    case "CONFLUENCE_CLOUD_BACKUP":
      return <Cloud size={size} aria-hidden="true" />;
    case "NOTION_EXPORT":
      return <FolderArchive size={size} aria-hidden="true" />;
    case "NOTION_API":
      return <Plug size={size} aria-hidden="true" />;
  }
}

export function SourceKindValue({ kind }: { kind: MigrationSourceKind }) {
  return (
    <span className="migration-inline-value">
      {sourceKindIcon(kind, ICON)}
      {sourceKindLabel(kind)}
    </span>
  );
}

function providerIcon(provider: string): ReactNode {
  switch (provider) {
    case "CONFLUENCE_DC":
      return <Server size={ICON} aria-hidden="true" />;
    case "CONFLUENCE_ARCHIVE":
      return <FileArchive size={ICON} aria-hidden="true" />;
    case "NOTION_EXPORT":
      return <FolderArchive size={ICON} aria-hidden="true" />;
    case "NOTION":
      return <Plug size={ICON} aria-hidden="true" />;
    default:
      return <CircleAlert size={ICON} aria-hidden="true" />;
  }
}

export function ProviderValue({ provider }: { provider: string }) {
  return (
    <span className="migration-inline-value">
      {providerIcon(provider)}
      {providerLabel(provider)}
    </span>
  );
}
