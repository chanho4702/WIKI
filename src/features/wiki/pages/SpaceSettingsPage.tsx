import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router";
import { Button, ConfirmDialog, EmptyState, Select, TextField, useToast } from "@chanho/react";
import { LayoutTemplate, ScrollText, Settings, Trash2, UserPlus, Users } from "lucide-react";
import { SettingsHeader, SettingsItem } from "../components/SettingsItem";
import type { SpaceGrant, Team, User } from "../store/types";
import {
  addSpaceGrant,
  deleteSpace,
  listSpaceGrants,
  listTeams,
  listUsers,
  removeSpaceGrant,
  searchUsers,
  updateSpace,
} from "../store/wikiStore";
import type { WikiOutletContext } from "../components/wikiContext";
import { AuditSettings } from "../components/AuditSettings";
import { TemplateSettings } from "../components/TemplateSettings";
import { SpaceExportPanel } from "../components/SpaceExportPanel";
import { SpaceLabelsEditor } from "../components/SpaceLabelsEditor";
import { displayUserName } from "../lib/userName";
import { TableSkeleton } from "../components/WikiSkeleton";

/** 설정 섹션 — 사이드바 항목과 URL 조각이 같은 목록에서 나온다. */
export const SETTINGS_SECTIONS = ["general", "permissions", "templates", "audit", "danger"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const SECTION_LABEL: Record<SettingsSection, string> = {
  general: "일반",
  permissions: "권한",
  templates: "템플릿",
  audit: "감사 로그",
  danger: "스페이스 삭제",
};

/** 설정은 아이콘 · 제목 · 한 줄 설명 구조다 — 사이드바 항목과 화면 머리가 같은 표에서 나온다. */
export const SECTION_ICON = {
  general: Settings,
  permissions: Users,
  templates: LayoutTemplate,
  audit: ScrollText,
  danger: Trash2,
} as const;

/** 사이드바용 짧은 설명 — 한 줄에 들어가야 한다. 긴 설명은 화면 머리(SECTION_DESC)에 있다. */
export const SECTION_SHORT: Record<SettingsSection, string> = {
  general: "이름 · 설명 · 라벨 · 내보내기",
  permissions: "누가 보고 편집하는지",
  templates: "새 문서의 틀",
  audit: "권한 변경 기록",
  danger: "되돌릴 수 없음",
};

export const SECTION_DESC: Record<SettingsSection, string> = {
  general: "스페이스 이름·설명·라벨을 바꾸고, 문서 전체를 내보냅니다.",
  permissions: "누가 보고, 댓글 달고, 편집하고, 관리할지 정합니다.",
  templates: "이 스페이스에서 새 문서를 만들 때 고를 수 있는 템플릿입니다.",
  audit: "권한이 언제 누구에 의해 어떻게 바뀌었는지의 기록입니다.",
  danger: "스페이스와 그 안의 모든 문서를 지웁니다. 되돌릴 수 없습니다.",
};

/** URL 조각은 사용자가 손댈 수 있다 — 모르는 값이면 조용히 첫 섹션으로 돌린다. */
function normalizedSection(raw: string | undefined): SettingsSection {
  return SETTINGS_SECTIONS.includes(raw as SettingsSection) ? (raw as SettingsSection) : "general";
}

const ROLE_LABEL: Record<SpaceGrant["role"], string> = {
  viewer: "보기",
  commenter: "댓글",
  editor: "편집",
  admin: "관리",
};

/**
 * 스페이스 설정 (`/spaces/:spaceId/settings`) — 컨플루언스의 스페이스 설정에 해당한다.
 *
 * 이전에는 백엔드에 이름 변경·삭제 API가 있는데도 **화면 진입점이 아예 없었다**. 한번 만든
 * 스페이스는 이름도 못 고치고 지울 수도 없었다(갭 분석 §3.5).
 *
 * 권한 탭은 org-service의 grant를 직접 다룬다. 이 스페이스의 ADMIN이거나 전역 관리자만 볼 수
 * 있고, 아니면 서버가 403을 준다 — 화면은 그 사실을 그대로 보여준다. 빈 목록으로 덮으면
 * "권한이 없는 건지 아무도 없는 건지"를 구분할 수 없다.
 */
export function SpaceSettingsPage() {
  const params = useParams();
  const spaceId = params.spaceId;
  const navigate = useNavigate();
  const toast = useToast();
  const { space, reloadPages, reloadSpaces } = useOutletContext<WikiOutletContext>();

  const [name, setName] = useState(space.name);
  const [description, setDescription] = useState(space.description ?? "");
  const [saving, setSaving] = useState(false);

  const [grants, setGrants] = useState<SpaceGrant[] | null>(null);
  const [grantError, setGrantError] = useState<string | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [subjectType, setSubjectType] = useState<"user" | "team">("user");
  const [subjectId, setSubjectId] = useState("");
  /* 대상 검색(U4) — 사람이 늘어나면 전체 목록 select로는 고를 수 없다. 사용자는 서버가
   * 걸러 주고(`GET /api/org/members?q=`), 팀은 목록이 짧아 화면에서 거른다. */
  const [term, setTerm] = useState("");
  const [userMatches, setUserMatches] = useState<User[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [role, setRole] = useState<SpaceGrant["role"]>("viewer");
  const [granting, setGranting] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /**
   * 마지막으로 서버에서 받은 이름·설명. 같은 스페이스가 다시 내려오면(라벨 저장 뒤 목록 갱신 등)
   * 사용자가 고치지 않은 칸만 새 값을 따라간다 — 저장 전인 이름·설명 초안을 덮어쓰지 않는다.
   */
  const baseline = useRef({ id: space.id, name: space.name, description: space.description ?? "" });
  useEffect(() => {
    const prev = baseline.current;
    const next = { id: space.id, name: space.name, description: space.description ?? "" };
    baseline.current = next;
    if (prev.id !== next.id) {
      setName(next.name);
      setDescription(next.description);
      return;
    }
    setName((current) => (current === prev.name ? next.name : current));
    setDescription((current) => (current === prev.description ? next.description : current));
  }, [space]);

  const reloadGrants = useCallback(async () => {
    if (!spaceId) return;
    setGrantError(null);
    try {
      setGrants(await listSpaceGrants(spaceId));
    } catch (e) {
      setGrants([]);
      setGrantError(e instanceof Error ? e.message : String(e));
    }
  }, [spaceId]);

  useEffect(() => {
    void reloadGrants();
    // 목록은 권한 표의 이름 풀이에도 쓰인다 — 검색 결과와 별개로 유지한다
    // 실패하면 이름이 `사용자 #id`로 보일 뿐 권한 표는 그대로다(선택지는 searchUsers가 읽고 그 실패는 따로 보인다)
    void listUsers().then(setUsers, () => setUsers([]));
    // 팀 선택지는 장애를 빈 목록으로 삼키지 않는다(W-18) — "팀 없음"과 "팀을 못 읽음"은 다르다
    setTeamError(null);
    void listTeams().then(setTeams, (e: unknown) => {
      setTeams([]);
      setTeamError(e instanceof Error ? e.message : String(e));
    });
  }, [reloadGrants]);

  useEffect(() => {
    if (subjectType !== "user") return;
    let cancelled = false;
    setSearchError(null);
    void searchUsers(term).then(
      (found) => {
        if (!cancelled) setUserMatches(found);
      },
      (e: unknown) => {
        // 검색이 안 되는 것과 결과가 없는 것은 다르다 — 빈 목록으로 덮지 않는다
        if (!cancelled) setSearchError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [subjectType, term]);

  const handleSave = async () => {
    if (!spaceId || !name.trim()) return;
    setSaving(true);
    try {
      await updateSpace(spaceId, { name, description });
      await reloadPages();
      await reloadSpaces?.(); // 셸·디렉토리의 이름도 새 값으로
      toast({ title: "스페이스 정보를 저장했습니다", appearance: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setSaving(false);
    }
  };

  const handleGrant = async () => {
    if (!spaceId || !subjectId) return;
    setGranting(true);
    try {
      await addSpaceGrant(spaceId, { subjectType, subjectId, role });
      setSubjectId("");
      await reloadGrants();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    } finally {
      setGranting(false);
    }
  };

  const handleRevoke = async (grant: SpaceGrant) => {
    try {
      await removeSpaceGrant(grant.id);
      await reloadGrants();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
    }
  };

  const handleDelete = async () => {
    if (!spaceId) return;
    setDeleting(true);
    try {
      await deleteSpace(spaceId);
      toast({ title: `"${space.name}" 스페이스를 삭제했습니다`, appearance: "success" });
      navigate("/spaces");
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : String(e), appearance: "danger" });
      setDeleting(false);
    }
  };

  const subjectLabel = (grant: SpaceGrant) =>
    grant.subjectType === "team"
      ? (teams.find((t) => t.id === grant.subjectId)?.name ?? `팀 #${grant.subjectId}`)
      : (users.find((u) => u.id === grant.subjectId)?.name ?? displayUserName(grant.subjectId));

  const candidates =
    subjectType === "team"
      ? teams.filter((t) => term.trim() === "" || t.name.toLowerCase().includes(term.trim().toLowerCase()))
      : (userMatches ?? users);

  /** 어떤 섹션을 그릴지는 URL이 정한다 — 설정 화면을 그대로 공유·북마크할 수 있어야 한다. */
  const section = normalizedSection(params.section);

  return (
    <div className="space-settings">
      {(() => {
        const Icon = SECTION_ICON[section];
        return (
          <SettingsHeader
            icon={<Icon size={20} aria-hidden="true" />}
            title={SECTION_LABEL[section]}
            description={`${SECTION_DESC[section]} — ${space.name} (${space.key})`}
          />
        );
      })()}

      {section === "general" ? (
        <>
        <div className="space-settings-form">
                <TextField
                  label="이름"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                />
                <TextField
                  label="설명 (선택)"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <Button
                  className="settings-save-action"
                  onClick={() => void handleSave()}
                  disabled={!name.trim() || saving}
                >
                  저장
                </Button>
              </div>
              <SpaceLabelsEditor space={space} onSaved={() => reloadSpaces?.()} />
              {/* 스페이스 내보내기(W23) — 문서 하나씩 받던 것을 스페이스 단위로. 관리자가 백업·이관에 쓴다 */}
              <SpaceExportPanel spaceId={space.id} spaceName={space.name} />
        </>
      ) : section === "permissions" ? (
        <div className="space-settings-form">
                {grantError ? (
                  <EmptyState
                    title="권한을 볼 수 없습니다"
                    description={grantError}
                    primaryAction={{ label: "다시 시도", onClick: () => void reloadGrants() }}
                  />
                ) : (
                  <>
                    <div className="space-settings-grant-add">
                      <TextField
                        label="대상 검색"
                        size="compact"
                        placeholder="이름으로 좁히기"
                        value={term}
                        onChange={(e) => {
                          setTerm(e.target.value);
                          setSubjectId("");
                        }}
                      />
                      <Select
                        label="대상 종류"
                        size="compact"
                        className="space-settings-grant-narrow"
                        options={[
                          { value: "user", label: "사용자" },
                          { value: "team", label: "팀" },
                        ]}
                        value={subjectType}
                        onValueChange={(next) => {
                          setSubjectType(next as "user" | "team");
                          setSubjectId("");
                        }}
                      />
                      {/* 좁히기는 왼쪽 "대상 검색"(서버 검색)이 한다 — 여기서 또 검색 입력을 띄우면 두 검색이 엇갈린다 */}
                      <Select
                        label="대상"
                        size="compact"
                        className="space-settings-grant-subject"
                        options={candidates.map((c) => ({ value: c.id, label: c.name }))}
                        value={subjectId}
                        onValueChange={setSubjectId}
                        placeholder="선택하세요"
                        noOptionsMessage="일치하는 대상이 없습니다"
                      />
                      <Select
                        label="역할"
                        size="compact"
                        className="space-settings-grant-narrow"
                        options={(["viewer", "commenter", "editor", "admin"] as const).map((r) => ({
                          value: r,
                          label: ROLE_LABEL[r],
                        }))}
                        value={role}
                        onValueChange={(next) => setRole(next as SpaceGrant["role"])}
                      />
                      {/* 기본 크기(32px) — 라벨 아래 compact 입력 줄과 높이를 맞춘다 */}
                      <Button
                        onClick={() => void handleGrant()}
                        disabled={!subjectId || granting}
                      >
                        추가
                      </Button>
                    </div>
                    {subjectType === "team" && teamError ? (
                      <p className="space-settings-grant-error" role="status">
                        팀 목록을 불러올 수 없습니다: {teamError}
                      </p>
                    ) : null}
                    {searchError ? (
                      <p className="space-settings-grant-error" role="status">
                        사용자를 검색할 수 없습니다: {searchError}
                      </p>
                    ) : null}
                    {/* 아직 계정이 없는 사람은 여기서 고를 수 없다 — 초대 화면으로 보낸다(U4 §6).
                      * 스페이스를 쿼리로 넘겨 어떤 리소스에서 왔는지는 남긴다. */}
                    <p className="space-settings-grant-invite">
                      찾는 사람이 없나요?{" "}
                      <Link to={`/admin/org/invitations?scope=SPACE&resourceId=${encodeURIComponent(space.id)}`}>
                        <UserPlus size={14} aria-hidden="true" /> 초대하기
                      </Link>
                    </p>
                    {grants === null ? (
                      <TableSkeleton
                        label="권한 로딩 중"
                        className="space-settings-grants"
                        headers={["대상", "종류", "역할", "작업"]}
                        rows={3}
                      />
                    ) : grants.length === 0 ? (
                      <EmptyState
                        title="지정된 권한이 없습니다"
                        description="사용자나 팀을 추가해 접근을 허용하세요."
                      />
                    ) : (
                      <table className="space-settings-grants">
                        <thead>
                          <tr>
                            <th scope="col">대상</th>
                            <th scope="col">종류</th>
                            <th scope="col">역할</th>
                            <th scope="col">작업</th>
                          </tr>
                        </thead>
                        <tbody>
                          {grants.map((grant) => (
                            <tr key={grant.id}>
                              <td>{subjectLabel(grant)}</td>
                              <td>{grant.subjectType === "team" ? "팀" : "사용자"}</td>
                              <td>{ROLE_LABEL[grant.role]}</td>
                              <td>
                                <Button
                                  size="small"
                                  variant="subtle"
                                  aria-label={`${subjectLabel(grant)} 권한 회수`}
                                  onClick={() => void handleRevoke(grant)}
                                >
                                  회수
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </div>
      ) : section === "templates" ? (
        <TemplateSettings spaceId={space.id} />
      ) : section === "audit" ? (
        <div className="space-settings-form">
          <AuditSettings spaceId={space.id} />
        </div>
      ) : (
        <div className="space-settings-form">
          <SettingsItem
            icon={<Trash2 size={18} aria-hidden="true" />}
            title="스페이스 삭제"
            description="이 스페이스의 모든 문서와 이력, 첨부파일이 함께 사라집니다. 되돌릴 수 없습니다."
            control={
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                스페이스 삭제
              </Button>
            }
          />
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="스페이스를 삭제할까요?"
        description={`"${space.name}"의 모든 문서와 이력이 사라집니다. 되돌릴 수 없습니다.`}
        confirmLabel="삭제"
        cancelLabel="취소"
        danger
        loading={deleting}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
