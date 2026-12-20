import { useState } from "react";
import { Banner, Button } from "@chanho/react";
import { GitCompare, History, Trash2 } from "lucide-react";
import type { LocalDraft } from "../lib/localDraft";
import { DiffView } from "./DiffView";

function formatSavedAt(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? ""
    : at.toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * "저장 안 된 변경 복구" 배너(WIKI-4) — 이 브라우저에 남은 복구본을 되살리거나 버린다.
 *
 * 그 뒤 서버에 새 버전이 저장됐으면(복구본의 기준 버전 < 지금 버전) 경고로 바꾸고 비교를 연다. 복구해도
 * 기준 버전은 복구본의 것이라, 저장하면 낙관적 락이 걸려 기존 충돌 화면(서버본과 나란히 비교)으로 간다 —
 * 남의 변경을 조용히 덮어쓰지 않는다.
 */
export function LocalDraftBanner({
  draft,
  serverVersion,
  serverTitle,
  serverBody,
  onRestore,
  onDiscard,
}: {
  draft: LocalDraft;
  serverVersion: number | null;
  serverTitle: string;
  serverBody: string;
  onRestore: () => void;
  onDiscard: () => void;
}) {
  const serverNewer = draft.baseVersion !== null && serverVersion !== null && serverVersion > draft.baseVersion;
  const [comparing, setComparing] = useState(serverNewer);
  const savedAt = formatSavedAt(draft.savedAt);
  return (
    <div className="local-draft-recovery">
      <Banner variant={serverNewer ? "warning" : "info"}>
        {serverNewer
          ? `이 브라우저에 저장하지 않은 변경이 남아 있습니다(${savedAt}). 그 뒤 서버에 새 버전(v${serverVersion})이 저장되었습니다 — 비교한 뒤 복구하세요. 복구한 내용을 저장하면 충돌 화면에서 한 번 더 확인합니다.`
          : `이 브라우저에 저장하지 않은 변경이 남아 있습니다(${savedAt}). 복구할까요?`}{" "}
        복구하거나 버리기를 고르면 편집할 수 있습니다.
      </Banner>
      <div className="local-draft-recovery-actions">
        <Button size="small" iconBefore={<History size={14} aria-hidden="true" />} onClick={onRestore}>
          변경 복구
        </Button>
        <Button
          size="small"
          variant="subtle"
          aria-expanded={comparing}
          iconBefore={<GitCompare size={14} aria-hidden="true" />}
          onClick={() => setComparing((open) => !open)}
        >
          {comparing ? "비교 닫기" : "서버본과 비교"}
        </Button>
        <Button
          size="small"
          variant="subtle"
          iconBefore={<Trash2 size={14} aria-hidden="true" />}
          onClick={onDiscard}
        >
          버리기
        </Button>
      </div>
      {comparing ? (
        <div className="local-draft-recovery-diff" aria-label="서버본과 복구본 비교">
          <DiffView oldText={`# ${serverTitle}\n\n${serverBody}`} newText={`# ${draft.title}\n\n${draft.body}`} />
        </div>
      ) : null}
    </div>
  );
}
