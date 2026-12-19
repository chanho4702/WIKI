import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router";
import type { WikiOutletContext } from "../components/wikiContext";
import {
  Banner,
  Button,
  Checkbox,
  Radio,
  RadioGroup,
  Select,
  Table,
  TextArea,
  TextField,
  useToast,
} from "@chanho/react";
import { ArrowLeft, ArrowRight, DatabaseBackup, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { SettingsHeader } from "../components/SettingsItem";
import type {
  MigrationArchiveEntry,
  MigrationCreateInput,
  MigrationJobOptions,
  MigrationLocationInput,
  MigrationMode,
  MigrationPreflightInput,
  MigrationPreflightResult,
  MigrationSpaceMapping,
  Space,
} from "../store/types";
import { createMigrationJob, listSpaces, preflightMigrationSource } from "../store/wikiStore";
import {
  checkSubjectLabel,
  fingerprintDetailLabel,
  fingerprintDetailValue,
  fingerprintFormatLabel,
  modeLabel,
  providerOfKind,
  SOURCE_KINDS,
  sourceKindDescription,
  sourceKindLabel,
  type MigrationSourceKind,
} from "../lib/migrationLabels";
import { formatBytes } from "../lib/migrationFormat";
import { ArchiveBrowser } from "../components/migration/ArchiveBrowser";
import { CheckLevelValue, SourceKindValue, sourceKindIcon } from "../components/migration/MigrationValue";

/**
 * 새 마이그레이션 마법사(`/admin/migrations/new`, WIKI-2 §F).
 *
 * ① 원본 종류(5) → ② 원본(접속·경로) → ③ 점검(스테이징 여유·위키 저장소 업로드 방식·원본 판별) → ④ 대상(기존 /
 * 새로 만들기) → ⑤ 실행 방식(시험·실제 + 옵션) → ⑥ 확인. 점검에서 차단 항목이 있으면 다음으로 가지 못한다 —
 * 모르는 원본을 일부만 옮기지 않는다.
 *
 * 비밀(DC 토큰·노션 토큰·S3 자격증명)은 **이 화면 안에서만** 산다: 점검·생성 요청 본문으로만 나가고 응답·저장·
 * URL 어디에도 남지 않으며, 잡을 만든 뒤 입력칸을 비운다(설계 §1.1 P8). 원본 입력이 바뀌면 점검 결과를 버린다.
 */

const STEPS = ["원본 종류", "원본", "점검", "대상", "실행 방식", "확인"] as const;
/** 빈 문자열은 Select의 "미선택"과 구분되지 않는다 — 센티널을 쓴다. */
const NO_SPACE = "__none";

interface MappingRow {
  key: string;
  sourceSpaceKey: string;
  /** 기존 스페이스 id, NO_SPACE(미선택), "__create"(같은 키로 새로 만들기). */
  target: string;
}

const isArchiveKind = (k: MigrationSourceKind | null) =>
  k === "CONFLUENCE_XML" || k === "CONFLUENCE_CLOUD_BACKUP" || k === "NOTION_EXPORT";

export function MigrationNewPage() {
  const navigate = useNavigate();
  const outlet = useOutletContext<WikiOutletContext | undefined>();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState(0);
  const [spaces, setSpaces] = useState<Space[]>([]);

  const [kind, setKind] = useState<MigrationSourceKind | null>(null);
  // DC REST
  const [baseUrl, setBaseUrl] = useState("");
  const [spaceKey, setSpaceKey] = useState("");
  const [token, setToken] = useState("");
  // 아카이브
  const [locKind, setLocKind] = useState<"MOUNT" | "S3">("MOUNT");
  const [picked, setPicked] = useState<MigrationArchiveEntry[]>([]);
  const [s3Uri, setS3Uri] = useState("");
  const [s3Key, setS3Key] = useState("");
  const [s3Secret, setS3Secret] = useState("");
  const [s3Region, setS3Region] = useState("");
  const [s3Endpoint, setS3Endpoint] = useState("");
  // 노션 API
  const [notionToken, setNotionToken] = useState("");
  const [rootPages, setRootPages] = useState("");
  const [sourceInstanceId, setSourceInstanceId] = useState("");

  const [preflight, setPreflight] = useState<MigrationPreflightResult | null>(null);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const [targetMode, setTargetMode] = useState<"existing" | "create">("existing");
  const [targetSpaceId, setTargetSpaceId] = useState(NO_SPACE);
  const [newKey, setNewKey] = useState("");
  const [newName, setNewName] = useState("");
  const [mappings, setMappings] = useState<MappingRow[]>([]);

  const [mode, setMode] = useState<MigrationMode>("DRY_RUN");
  const [historyVersions, setHistoryVersions] = useState("10");
  const [attachmentVersions, setAttachmentVersions] = useState<"LATEST" | "ALL">("LATEST");
  const [deferIndexing, setDeferIndexing] = useState(true);
  const [propagateDeletes, setPropagateDeletes] = useState<"REPORT" | "TRASH">("REPORT");
  const [forgetCredentials, setForgetCredentials] = useState(true);
  const [rateLimit, setRateLimit] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void listSpaces()
      .then(setSpaces)
      .catch(() => setSpaces([]));
  }, []);

  const provider = kind ? providerOfKind(kind) : null;
  const usesRateLimit = kind === "CONFLUENCE_DC" || kind === "NOTION_API";
  const hasSecret =
    (kind === "CONFLUENCE_DC" && token !== "") ||
    (kind === "NOTION_API" && notionToken !== "") ||
    (isArchiveKind(kind) && locKind === "S3" && s3Secret !== "");

  const location = (): MigrationLocationInput | undefined => {
    if (!isArchiveKind(kind)) return undefined;
    if (locKind === "S3") {
      return {
        kind: "S3",
        uri: s3Uri.trim(),
        credentials: s3Key && s3Secret
          ? { accessKeyId: s3Key, secretAccessKey: s3Secret, region: s3Region || undefined, endpoint: s3Endpoint || undefined }
          : null,
      };
    }
    return {
      kind: "MOUNT",
      path: picked[0]?.path ?? "",
      ...(kind === "NOTION_EXPORT" && picked.length > 0
        ? { parts: picked.map((p) => ({ path: p.path, sizeBytes: p.sizeBytes })) }
        : {}),
    };
  };

  const sourceInput = (): Omit<MigrationPreflightInput, "provider"> => ({
    ...(kind === "CONFLUENCE_DC" ? { source: { baseUrl, spaceKey, token } } : {}),
    ...(isArchiveKind(kind) ? { location: location() } : {}),
    ...(kind === "NOTION_API"
      ? { notion: { token: notionToken, rootPageIds: rootPages.split(/[\s,]+/).filter(Boolean) } }
      : {}),
  });

  /** 점검 요청 — 만들 잡의 원본·위치(S3 엔드포인트·리전 포함)·이력 판 수와 같은 값이다. */
  const preflightInput = (): MigrationPreflightInput | null => {
    if (!provider) return null;
    const expectedBytes = picked.reduce((sum, p) => sum + (p.sizeBytes ?? 0), 0);
    return {
      provider,
      ...sourceInput(),
      ...(expectedBytes > 0 ? { expectedBytes } : {}),
      historyVersions: Number(historyVersions) || 0,
    };
  };
  /**
   * 점검 결과는 **그 요청과 똑같은 생성 본문에만** 유효하다. 원본·S3 설정·이력 판 수 중 하나라도 바뀌면 그 결과는 다른
   * 잡의 점검이다 — 요청 지문으로 대조하고, 다르면 점검을 통과하지 않은 것으로 본다(단계 건너뛰기로도 못 피한다).
   */
  const preflightKey = JSON.stringify(preflightInput());
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const preflightFresh = preflight !== null && checkedKey === preflightKey;
  const preflightPassed = preflightFresh && !preflight.blocked;
  const shownPreflight = preflightFresh ? preflight : null;
  const shownPreflightError = errorKey === preflightKey ? preflightError : null;

  const runPreflight = async () => {
    const input = preflightInput();
    if (!input) return;
    const key = JSON.stringify(input);
    setChecking(true);
    setPreflightError(null);
    setErrorKey(null);
    try {
      const result = await preflightMigrationSource(input);
      setPreflight(result);
      setCheckedKey(key);
    } catch (e) {
      setPreflightError(e instanceof Error ? e.message : String(e));
      setErrorKey(key);
    } finally {
      setChecking(false);
    }
  };

  // 점검 단계에 들어오면, 지금 입력에 대한 결과가 없을 때만 바로 한 번 돈다.
  useEffect(() => {
    if (step === 2 && !preflightFresh && !checking && errorKey !== preflightKey) void runPreflight();
    // checking·errorKey·runPreflight는 일부러 뺀다 — 넣으면 점검이 끝나거나 실패하는 순간 다시 돌아
    // 같은 입력을 되풀이 점검한다. 단계 진입과 입력 변경에만 반응한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, preflightKey, preflightFresh]);

  const historyNumber = Number(historyVersions);
  const historyValid = /^\d+$/.test(historyVersions.trim()) && historyNumber >= 0 && historyNumber <= 100;
  const rateNumber = Number(rateLimit);
  const rateValid =
    !usesRateLimit ||
    rateLimit.trim() === "" ||
    (Number.isFinite(rateNumber) && rateNumber >= 0.1 && rateNumber <= (kind === "NOTION_API" ? 3 : 200));
  const mappingValid = mappings.every(
    (m) => m.sourceSpaceKey.trim() !== "" && m.target !== NO_SPACE,
  );

  const stepValid = (index: number): boolean => {
    switch (index) {
      case 0:
        return kind !== null;
      case 1:
        if (kind === "CONFLUENCE_DC") return baseUrl.trim() !== "" && spaceKey.trim() !== "" && token.trim() !== "";
        if (kind === "NOTION_API") return notionToken.trim() !== "" && sourceInstanceId.trim() !== "";
        if (isArchiveKind(kind)) {
          const where = locKind === "S3" ? s3Uri.trim() !== "" : picked.length > 0;
          return where && sourceInstanceId.trim() !== "";
        }
        return false;
      case 2:
        return preflightPassed;
      case 3:
        return (targetMode === "existing" ? targetSpaceId !== NO_SPACE : newKey.trim() !== "" && newName.trim() !== "") && mappingValid;
      case 4:
        return historyValid && rateValid;
      default:
        return true;
    }
  };

  /** 앞 단계가 전부 유효해야 그 단계로 간다 — 확인 단계로 바로 건너뛰어 점검을 피하지 못한다. */
  const reachable = (index: number) => index <= visited && Array.from({ length: index }, (_, i) => i).every(stepValid);

  const go = (next: number) => {
    setStep(next);
    setVisited((v) => Math.max(v, next));
  };

  const options = (): MigrationJobOptions => ({
    historyVersions: historyNumber,
    attachmentVersions,
    deferIndexing,
    propagateDeletes,
    ...(hasSecret ? { forgetCredentials } : {}),
    ...(usesRateLimit && rateLimit.trim() !== "" ? { sourceRateLimit: rateNumber } : {}),
  });

  const spaceMappings = (): MigrationSpaceMapping[] => {
    const out: MigrationSpaceMapping[] = [];
    if (targetMode === "create") {
      out.push({
        sourceSpaceKey: kind === "CONFLUENCE_DC" ? spaceKey.trim() : "*",
        createSpace: { key: newKey.trim(), name: newName.trim() },
      });
    }
    for (const m of mappings) {
      out.push(
        m.target === "__create"
          ? { sourceSpaceKey: m.sourceSpaceKey.trim(), createSpace: { key: m.sourceSpaceKey.trim(), name: m.sourceSpaceKey.trim() } }
          : { sourceSpaceKey: m.sourceSpaceKey.trim(), targetSpaceId: m.target },
      );
    }
    return out;
  };

  const clearSecrets = () => {
    setToken("");
    setNotionToken("");
    setS3Secret("");
    setS3Key("");
  };

  const handleCreate = async () => {
    // 마지막 방어선 — 화면이 어떻게 여기 왔든 지금 본문에 대한 점검을 통과하지 않았으면 만들지 않는다.
    if (!provider || !reachable(STEPS.length - 1)) return;
    setCreating(true);
    try {
      const input: MigrationCreateInput = {
        provider,
        mode,
        ...(targetMode === "existing" ? { targetSpaceId } : {}),
        ...(sourceInstanceId.trim() ? { sourceInstanceId: sourceInstanceId.trim() } : {}),
        ...sourceInput(),
        spaceMappings: spaceMappings(),
        options: options(),
      };
      const job = await createMigrationJob(input);
      // 비밀은 잡을 만든 순간 화면에서도 지운다 — 다시 보여줄 일이 없다.
      clearSecrets();
      // 새 스페이스를 만든 잡이면 셸의 스페이스 목록을 먼저 다시 읽는다 — 안 그러면 완료 링크가 모르는 id로 보여 첫 스페이스로 튕긴다.
      if (input.spaceMappings?.some((m) => m.createSpace)) await outlet?.reloadSpaces?.();
      navigate(`/admin/migrations/${job.id}`);
    } catch (e) {
      toast({
        title: "마이그레이션을 만들지 못했습니다",
        description: e instanceof Error ? e.message : String(e),
        appearance: "danger",
      });
    } finally {
      setCreating(false);
    }
  };

  const spaceOptions = spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }));
  const spaceName = (id: string) => spaces.find((s) => s.id === id)?.name ?? `스페이스 #${id}`;

  return (
    <div className="space-settings migration-wide">
      <Link className="migration-back" to="/admin/migrations">
        <ArrowLeft size={14} aria-hidden="true" /> 마이그레이션 목록
      </Link>
      <SettingsHeader
        icon={<DatabaseBackup size={20} aria-hidden="true" />}
        title="새 마이그레이션"
        description="원본을 고르고 점검한 뒤 대상 스페이스와 실행 방식을 정합니다."
      />

      <ol className="migration-steps" aria-label="마법사 단계">
        {STEPS.map((name, i) => (
          <li key={name} className="migration-step" data-state={i === step ? "current" : i < step ? "done" : "todo"}>
            <button
              type="button"
              className="migration-step-button"
              aria-current={i === step ? "step" : undefined}
              disabled={i !== step && !reachable(i)}
              onClick={() => go(i)}
            >
              <span className="migration-step-number" aria-hidden="true">
                {i + 1}
              </span>
              {name}
            </button>
          </li>
        ))}
      </ol>

      <form
        className="space-settings-form migration-wizard"
        aria-label={`새 마이그레이션 — ${STEPS[step]}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (step < STEPS.length - 1) {
            if (stepValid(step)) go(step + 1);
          } else void handleCreate();
        }}
      >
        <h2 className="migration-section-title">
          {step + 1}. {STEPS[step]}
        </h2>

        {step === 0 ? (
          <RadioGroup
            className="migration-kinds"
            aria-label="원본 종류"
            value={kind ?? ""}
            onValueChange={(next: string) => {
              const k = next as MigrationSourceKind;
              setKind(k);
              setPicked([]);
              setRateLimit(k === "NOTION_API" ? "2.5" : k === "CONFLUENCE_DC" ? "20" : "");
            }}
          >
            {SOURCE_KINDS.map((k) => (
              <div key={k} className="migration-kind" data-selected={kind === k ? "true" : undefined}>
                <Radio
                  value={k}
                  label={
                    <span className="migration-kind-label">
                      {sourceKindIcon(k, 18)}
                      <span>
                        <span className="migration-kind-name">{sourceKindLabel(k)}</span>
                        <span className="migration-hint migration-kind-desc">{sourceKindDescription(k)}</span>
                      </span>
                    </span>
                  }
                />
              </div>
            ))}
          </RadioGroup>
        ) : null}

        {step === 1 && kind ? (
          <div className="migration-fields">
            <p className="migration-hint">
              <SourceKindValue kind={kind} />
            </p>
            {kind === "CONFLUENCE_DC" ? (
              <>
                <TextField
                  label="원본 컨플루언스 주소"
                  description="예: https://confluence.example.com"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
                <TextField
                  label="원본 스페이스 키"
                  description="컨플루언스 스페이스 URL의 키입니다. 예: DOCS"
                  value={spaceKey}
                  onChange={(e) => setSpaceKey(e.target.value)}
                />
                {/* 토큰은 입력 중에도 가리고 잡을 만든 뒤에는 지운다 — 서버는 응답으로 돌려주지 않는다 */}
                <TextField
                  label="접근 토큰(PAT)"
                  type="password"
                  autoComplete="off"
                  description="요청에만 쓰이고 화면에는 다시 표시되지 않습니다."
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              </>
            ) : null}

            {isArchiveKind(kind) ? (
              <>
                <RadioGroup
                  className="migration-mode"
                  aria-label="원본 위치"
                  value={locKind}
                  onValueChange={(v: string) => setLocKind(v as "MOUNT" | "S3")}
                >
                  <Radio value="MOUNT" label="서버 경로 — 운영 담당이 서버 원본 디렉터리에 둔 파일" />
                  <Radio value="S3" label="S3 호환 저장소 — s3://버킷/키" />
                </RadioGroup>
                {locKind === "MOUNT" ? (
                  <>
                    <ArchiveBrowser
                      key={kind}
                      initialPath={kind === "NOTION_EXPORT" ? "notion" : "confluence"}
                      multiple={kind === "NOTION_EXPORT"}
                      selected={picked}
                      onSelect={setPicked}
                    />
                    <p className="migration-hint">
                      {picked.length === 0
                        ? kind === "NOTION_EXPORT"
                          ? "내보내기 파트 zip을 모두 고르세요."
                          : "백업 zip 하나를 고르세요."
                        : `고른 파일 ${picked.length}개 · ${formatBytes(picked.reduce((s, p) => s + (p.sizeBytes ?? 0), 0))}`}
                    </p>
                  </>
                ) : (
                  <>
                    <TextField
                      label="S3 위치"
                      description="예: s3://backups/confluence/site-2026-11.zip"
                      value={s3Uri}
                      onChange={(e) => setS3Uri(e.target.value)}
                    />
                    <TextField label="액세스 키" autoComplete="off" value={s3Key} onChange={(e) => setS3Key(e.target.value)} />
                    <TextField
                      label="비밀 키"
                      type="password"
                      autoComplete="off"
                      description="암호화해 저장하고 화면·응답에 다시 나오지 않습니다. 비우면 서버의 기본 자격증명을 씁니다."
                      value={s3Secret}
                      onChange={(e) => setS3Secret(e.target.value)}
                    />
                    <TextField label="리전(선택)" value={s3Region} onChange={(e) => setS3Region(e.target.value)} />
                    <TextField
                      label="엔드포인트(선택)"
                      description="MinIO 등 S3 호환 저장소 주소"
                      value={s3Endpoint}
                      onChange={(e) => setS3Endpoint(e.target.value)}
                    />
                  </>
                )}
              </>
            ) : null}

            {kind === "NOTION_API" ? (
              <>
                <TextField
                  label="노션 통합 토큰"
                  type="password"
                  autoComplete="off"
                  description="요청에만 쓰이고 화면에는 다시 표시되지 않습니다."
                  value={notionToken}
                  onChange={(e) => setNotionToken(e.target.value)}
                />
                <TextArea
                  label="시작 페이지 id(선택)"
                  description="비우면 통합에 공유된 페이지 전부. 쉼표나 줄바꿈으로 나눕니다."
                  value={rootPages}
                  onChange={(e) => setRootPages(e.target.value)}
                />
              </>
            ) : null}

            {kind !== "CONFLUENCE_DC" ? (
              <TextField
                label="원본 식별자"
                description={
                  kind === "NOTION_EXPORT" || kind === "NOTION_API"
                    ? "노션 워크스페이스 id. 나중의 노션 API 델타와 같은 값이어야 이미 옮긴 문서를 이어 받습니다."
                    : "원본 사이트 호스트(예: wiki.example.com). 나중의 REST 델타와 같은 값이어야 이미 옮긴 문서를 이어 받습니다."
                }
                value={sourceInstanceId}
                onChange={(e) => setSourceInstanceId(e.target.value)}
              />
            ) : null}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="migration-fields">
            {shownPreflightError !== null ? <Banner variant="danger">점검하지 못했습니다: {shownPreflightError}</Banner> : null}
            {shownPreflight ? (
              <>
                {shownPreflight.blocked ? (
                  <Banner variant="danger">차단 항목이 있어 진행할 수 없습니다 — 원본·설정을 고친 뒤 다시 점검하세요.</Banner>
                ) : (
                  <Banner variant="info">점검을 통과했습니다.</Banner>
                )}
                <Table
                  aria-label="점검 결과"
                  columns={[
                    { key: "level", header: "결과", render: (row) => <CheckLevelValue level={row.level} /> },
                    { key: "subject", header: "항목" },
                    { key: "message", header: "내용" },
                  ]}
                  rows={shownPreflight.checks.map((c, i) => ({ ...c, id: `${c.code}-${i}`, subject: checkSubjectLabel(c.code) }))}
                />
                {shownPreflight.fingerprint ? (
                  <dl className="migration-facts" aria-label="원본 판별">
                    <div>
                      <dt>원본 판별</dt>
                      <dd>
                        {fingerprintFormatLabel(shownPreflight.fingerprint.format)}
                        {shownPreflight.fingerprint.supported ? " · 지원" : ` · 지원 안 함${shownPreflight.fingerprint.reason ? ` — ${shownPreflight.fingerprint.reason}` : ""}`}
                      </dd>
                    </div>
                    {Object.entries(shownPreflight.fingerprint.details)
                      .filter(([, v]) => v !== "")
                      .map(([k, v]) => (
                        <div key={k}>
                          <dt>{fingerprintDetailLabel(k)}</dt>
                          <dd>{k === "sizeBytes" ? formatBytes(Number(v)) : fingerprintDetailValue(k, v)}</dd>
                        </div>
                      ))}
                  </dl>
                ) : null}
              </>
            ) : checking ? (
              <Table
                aria-label="점검 결과"
                loading
                loadingLabel="원본 점검 중"
                columns={[
                  { key: "level", header: "결과" },
                  { key: "subject", header: "항목" },
                  { key: "message", header: "내용" },
                ]}
                rows={[]}
              />
            ) : null}
            <Button
              type="button"
              variant="subtle"
              loading={checking}
              iconBefore={<RefreshCw size={16} aria-hidden="true" />}
              onClick={() => void runPreflight()}
            >
              다시 점검
            </Button>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="migration-fields">
            <RadioGroup
              className="migration-mode"
              aria-label="대상 스페이스 방식"
              value={targetMode}
              onValueChange={(v: string) => setTargetMode(v as "existing" | "create")}
            >
              <Radio value="existing" label="기존 스페이스에 넣기" />
              <Radio value="create" label="새 스페이스 만들기" />
            </RadioGroup>
            {targetMode === "existing" ? (
              <>
                <Select
                  label="대상 스페이스"
                  searchable
                  searchPlaceholder="스페이스 이름·키로 찾기"
                  value={targetSpaceId}
                  options={[{ value: NO_SPACE, label: "스페이스를 고르세요" }, ...spaceOptions]}
                  onValueChange={setTargetSpaceId}
                />
                <p className="migration-hint">기존 문서와 섞이지 않도록 빈 스페이스를 권장합니다.</p>
              </>
            ) : (
              <>
                <TextField label="새 스페이스 키" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
                <TextField label="새 스페이스 이름" value={newName} onChange={(e) => setNewName(e.target.value)} />
                <p className="migration-hint">같은 키의 스페이스가 이미 있으면 그 스페이스를 씁니다(새로 만들기는 전역 관리자만).</p>
              </>
            )}

            {kind === "CONFLUENCE_XML" || kind === "CONFLUENCE_CLOUD_BACKUP" ? (
              <section className="migration-mappings" aria-labelledby="migration-mappings-title">
                <h3 className="migration-count-title" id="migration-mappings-title">
                  원본 스페이스별 대상(선택)
                </h3>
                <p className="migration-hint">
                  사이트 백업에는 스페이스가 여럿입니다. 여기 적지 않은 스페이스는 위의 기본 대상으로 갑니다.
                </p>
                {mappings.map((m, i) => (
                  <div key={m.key} className="migration-mapping-row">
                    <TextField
                      label={`원본 스페이스 키 ${i + 1}`}
                      value={m.sourceSpaceKey}
                      onChange={(e) =>
                        setMappings((rows) => rows.map((r) => (r.key === m.key ? { ...r, sourceSpaceKey: e.target.value } : r)))
                      }
                    />
                    <Select
                      label={`대상 ${i + 1}`}
                      value={m.target}
                      options={[
                        { value: NO_SPACE, label: "고르세요" },
                        { value: "__create", label: "같은 키로 새로 만들기" },
                        ...spaceOptions,
                      ]}
                      onValueChange={(v) =>
                        setMappings((rows) => rows.map((r) => (r.key === m.key ? { ...r, target: v } : r)))
                      }
                    />
                    <Button
                      type="button"
                      variant="subtle"
                      iconOnly
                      aria-label={`매핑 ${i + 1} 지우기`}
                      iconBefore={<Trash2 size={16} aria-hidden="true" />}
                      onClick={() => setMappings((rows) => rows.filter((r) => r.key !== m.key))}
                    />
                  </div>
                ))}
                <Button
                  type="button"
                  variant="subtle"
                  size="small"
                  iconBefore={<Plus size={14} aria-hidden="true" />}
                  onClick={() =>
                    setMappings((rows) => [
                      ...rows,
                      { key: String(Date.now() + rows.length), sourceSpaceKey: "", target: NO_SPACE },
                    ])
                  }
                >
                  매핑 추가
                </Button>
              </section>
            ) : null}
          </div>
        ) : null}

        {step === 4 ? (
          <div className="migration-fields">
            <RadioGroup
              className="migration-mode"
              aria-label="실행 모드"
              value={mode}
              onValueChange={(next: string) => setMode(next as MigrationMode)}
            >
              <Radio value="DRY_RUN" label="시험 실행 — 문서를 만들지 않고 보고서만 냅니다" />
              <Radio value="IMPORT" label="실제 이관 — 대상 스페이스에 문서를 만듭니다" />
            </RadioGroup>
            <TextField
              label="이력 판 수"
              inputMode="numeric"
              description="문서마다 최근 몇 판까지 옮길지(0~100, 위키 보존 개수 이하)."
              error={historyValid ? undefined : "0~100 사이의 정수를 입력하세요"}
              value={historyVersions}
              onChange={(e) => setHistoryVersions(e.target.value)}
            />
            <RadioGroup
              className="migration-mode"
              aria-label="첨부 이력"
              value={attachmentVersions}
              onValueChange={(v: string) => setAttachmentVersions(v as "LATEST" | "ALL")}
            >
              <Radio value="LATEST" label="첨부는 최신판만" />
              <Radio value="ALL" label="첨부 이력판까지 모두" />
            </RadioGroup>
            <Checkbox
              label="색인은 끝난 뒤 한 번에(이관 중 검색 색인 보류 — 대량 이관 권장)"
              checked={deferIndexing}
              onCheckedChange={(on) => setDeferIndexing(on === true)}
            />
            <RadioGroup
              className="migration-mode"
              aria-label="원본 삭제 처리"
              value={propagateDeletes}
              onValueChange={(v: string) => setPropagateDeletes(v as "REPORT" | "TRASH")}
            >
              <Radio value="REPORT" label="델타에서 원본 삭제를 찾으면 보고만" />
              <Radio value="TRASH" label="승인하면 위키 휴지통으로 보내기(복구 가능)" />
            </RadioGroup>
            {usesRateLimit ? (
              <TextField
                label="원본 속도 예산(초당 요청)"
                inputMode="decimal"
                description={
                  kind === "NOTION_API"
                    ? "노션 API는 초당 3회 이하. 비우면 서버 기본값."
                    : "같은 원본 사이트를 보는 잡이 함께 쓰는 예산(0.1~200). 비우면 서버 기본값."
                }
                error={rateValid ? undefined : kind === "NOTION_API" ? "0.1~3 사이로 입력하세요" : "0.1~200 사이로 입력하세요"}
                value={rateLimit}
                onChange={(e) => setRateLimit(e.target.value)}
              />
            ) : null}
            {hasSecret ? (
              <Checkbox
                label="끝나면 원본 자격증명을 파기"
                checked={forgetCredentials}
                onCheckedChange={(on) => setForgetCredentials(on === true)}
              />
            ) : null}
          </div>
        ) : null}

        {step === 5 && !preflightPassed ? (
          <Banner variant="warning" action={{ label: "다시 점검하기", onClick: () => go(2) }}>
            점검 뒤 원본이나 이력 판 수가 바뀌었습니다 — 바뀐 내용으로 다시 점검해야 만들 수 있습니다.
          </Banner>
        ) : null}

        {step === 5 && kind ? (
          <dl className="migration-facts" aria-label="만들 잡 요약">
            <div>
              <dt>원본 종류</dt>
              <dd>
                <SourceKindValue kind={kind} />
              </dd>
            </div>
            <div>
              <dt>원본</dt>
              <dd>
                {kind === "CONFLUENCE_DC"
                  ? `${baseUrl} · ${spaceKey}`
                  : kind === "NOTION_API"
                    ? `노션 API · 토큰 입력됨`
                    : locKind === "S3"
                      ? s3Uri
                      : picked.map((p) => p.path).join(", ")}
              </dd>
            </div>
            {sourceInstanceId.trim() ? (
              <div>
                <dt>원본 식별자</dt>
                <dd>{sourceInstanceId.trim()}</dd>
              </div>
            ) : null}
            <div>
              <dt>대상</dt>
              <dd>
                {targetMode === "existing"
                  ? spaceName(targetSpaceId)
                  : `새 스페이스 ${newName.trim()} (${newKey.trim()})`}
                {mappings.length > 0 ? ` · 스페이스별 매핑 ${mappings.length}개` : ""}
              </dd>
            </div>
            <div>
              <dt>실행 모드</dt>
              <dd>{modeLabel(mode)}</dd>
            </div>
            <div>
              <dt>옵션</dt>
              <dd>
                이력 {historyNumber}판 · 첨부 {attachmentVersions === "ALL" ? "모든 판" : "최신판"} · 색인{" "}
                {deferIndexing ? "끝난 뒤" : "즉시"} · 원본 삭제 {propagateDeletes === "TRASH" ? "승인 후 휴지통" : "보고만"}
                {usesRateLimit && rateLimit.trim() ? ` · 초당 ${rateLimit}회` : ""}
              </dd>
            </div>
            <div>
              <dt>점검</dt>
              <dd className="migration-inline-value">
                <ShieldCheck size={14} aria-hidden="true" />
                통과
              </dd>
            </div>
          </dl>
        ) : null}

        <div className="migration-wizard-nav">
          <Button
            type="button"
            variant="subtle"
            disabled={step === 0}
            iconBefore={<ArrowLeft size={16} aria-hidden="true" />}
            onClick={() => go(step - 1)}
          >
            이전
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="submit" disabled={!stepValid(step)} iconBefore={<ArrowRight size={16} aria-hidden="true" />}>
              다음
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={creating || !reachable(STEPS.length - 1)}
              loading={creating}
              iconBefore={<Plus size={16} aria-hidden="true" />}
            >
              마이그레이션 만들기
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
