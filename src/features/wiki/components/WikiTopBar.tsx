import { Suspense, lazy, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Avatar, Badge, Button, Dropdown, Modal, ProductSwitcher, TopBar } from "@chanho/react";
import { Bell, Database, DatabaseBackup, Keyboard, KeyRound, LogOut, Moon, PanelLeft, ScrollText, Search, Settings, SlidersHorizontal, Sun, UserRound, Users } from "lucide-react";
import { personPath } from "../lib/people";
import type { Space, User } from "../store/types";
import { getOrgMe } from "../store/wikiStore";
import { useTheme } from "../../../app/theme";
import { useAuth } from "../../../auth/AuthGate";
import { GlobalSearchField } from "./GlobalSearchField";
import { NotificationBell } from "./NotificationBell";
import { useReadOnly } from "../lib/readOnly";
import { usePlatformFeatures } from "../lib/usePlatformFeatures";
import { SkeletonLines } from "./WikiSkeleton";
import { WikiBrandLogo } from "./WikiBrandLogo";
import { CURRENT_PRODUCT, switcherProducts } from "../lib/products";
import { commandPaletteShortcutLabel, isCommandPaletteKey } from "../lib/commandPaletteKey";

// 도움말은 편집기 명령 목록을 참조한다. 닫힌 모달까지 미리 불러오면 읽기 화면에도
// TipTap이 포함되므로, 실제로 도움말을 열 때만 같은 단일 원천을 가져온다.
const ShortcutHelpModal = lazy(() => import("./ShortcutHelpModal").then((m) => ({ default: m.ShortcutHelpModal })));
// ⌘K 팔레트(WIKI-4)도 처음 열 때만 불러온다 — 단축키 리스너만 상단바에 남는다
const CommandPaletteHost = lazy(() => import("./CommandPaletteHost").then((m) => ({ default: m.CommandPaletteHost })));

export interface WikiTopBarProps {
  /** 지정하면 브랜드 슬롯 좌측에 사이드바 토글 버튼을 렌더한다(WikiLayout 전용 — 사이드바가 있는
   * 화면에서만 의미가 있다). 미지정 시 토글 버튼 없이 브랜드만 보인다(SpaceDirectoryPage처럼
   * 사이드바가 없는 화면). */
  onSidebarToggle?: () => void;
  /** 토글 버튼의 aria-expanded 값 — onSidebarToggle을 넘길 때 함께 넘긴다. */
  sidebarExpanded?: boolean;
  /** 헤더 중앙 검색 인풋 오른쪽에 놓이는 "만들기" 컨트롤(선택). */
  create?: ReactNode;
  /** 셸이 읽은 현재 사용자(null이면 아바타 메뉴를 그리지 않는다) — 홈 인사말과 같은 값을 공유한다. */
  currentUser: User | null;
  /** ⌘K 팔레트의 스페이스 이동 목록 */
  spaces?: Space[];
  /** 지금 보고 있는 스페이스 — 팔레트의 "전체 검색"을 그 스페이스로 좁혀 시작한다 */
  currentSpaceId?: string | null;
  /** 팔레트의 "새 문서"·"새 스페이스" — 읽기 전용이면 넘기지 않는다 */
  onCreatePage?: () => void;
  onCreateSpace?: () => void;
}

/**
 * 상단 고정 바(TopBar) — 원래 WikiLayout에 인라인으로 있던 브랜드/사이드바 토글(W7 T6)/
 * 다크모드 스위치/로그아웃/아바타를 그대로 옮긴 것 (W7 T7). SpaceDirectoryPage처럼 사이드바가
 * 없는 화면에서도 재사용하기 위해 onSidebarToggle을 선택적으로 받는다 — 계약: WikiLayout의
 * 동작은 이 추출 전후로 무변경이다.
 */
export function WikiTopBar({
  onSidebarToggle,
  sidebarExpanded,
  create,
  currentUser: me,
  spaces = [],
  currentSpaceId = null,
  onCreatePage,
  onCreateSpace,
}: WikiTopBarProps) {
  const readOnly = useReadOnly();
  const { theme, toggle } = useTheme();
  const { user: authUser, logout } = useAuth();
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** 한 번 열었으면 계속 마운트해 둔다 — 닫힘 처리(포커스 복귀)를 DS가 끝낼 수 있게 */
  const [paletteLoaded, setPaletteLoaded] = useState(false);

  // ⌘K / Ctrl+K — 열려 있으면 닫는다(토글). 편집기 안의 Mod-k(링크)는 건드리지 않는다
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isCommandPaletteKey(event)) return;
      event.preventDefault(); // 브라우저 주소창 검색(Ctrl+K)으로 새지 않게
      setPaletteLoaded(true);
      setPaletteOpen((open) => !open);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  /*
   * 전역 관리자에게만 관리 항목을 띄운다.
   *
   * 판단 근거는 `/api/org/me.globalRoles`다(U4, 설계 §6) — org-service의 GLOBAL/ADMIN grant에서
   * 나오며 Keycloak realm role과는 다른 개념이라 토큰의 roles로 대신할 수 없다. 전에는 관리자
   * 전용 엔드포인트(색인 현황)를 찔러 성공 여부로 판단했는데, 그러면 **그 서비스의 장애가
   * "관리자가 아님"으로 둔갑해** 관리 메뉴가 통째로 사라진다. 상단바는 앱당 한 번 마운트되므로
   * 세션당 요청 하나로 끝난다.
   */
  const [isGlobalAdmin, setIsGlobalAdmin] = useState(false);
  useEffect(() => {
    // 읽기 전용(익명) 인스턴스에는 관리자 메뉴 자체가 없다 — 물어봐야 401/403 잡음만 남는다.
    if (readOnly) return;
    let cancelled = false;
    void getOrgMe()
      .then((me) => {
        if (!cancelled) setIsGlobalAdmin(me.globalRoles.includes("ADMIN"));
      })
      .catch(() => {
        if (!cancelled) setIsGlobalAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [readOnly]);

  /*
   * 설치 옵션(`/api/platform/features`) — 통합 검색이 꺼진 설치(`SEARCH_MODE=lite`)에는 색인 자체가
   * 없어 "검색 색인 관리"가 죽은 화면으로 안내한다. 못 읽으면 라이트로 접히므로(설계 §6.2) 이
   * 항목은 **확실히 켜진 설치에서만** 뜬다. 조회는 세션 1회다.
   */
  const features = usePlatformFeatures();
  const reindexAvailable = features?.search.reindex ?? false;

  return (
    <TopBar
      searchTrailing={
        <>
          <GlobalSearchField />
          {create}
        </>
      }
      brand={
        <>
          {onSidebarToggle ? (
            <Button
              variant="ghost"
              iconOnly
              className="wiki-sidebar-toggle"
              aria-label="사이드바 토글"
              aria-expanded={!!sidebarExpanded}
              onClick={onSidebarToggle}
            >
              <PanelLeft size={18} aria-hidden="true" />
            </Button>
          ) : null}
          {/* 워드마크가 곧 제품 전환 메뉴다(§5.1). 공개 문서 인스턴스는 사용자·설치 옵션 개념이 없어
            * 다른 제품으로 보낼 곳이 없다 — 같은 워드마크를 홈 링크로만 둔다. */}
          {readOnly ? (
            <Link to="/home" className="wiki-brand" aria-label="WorkPage 홈">
              <WikiBrandLogo />
            </Link>
          ) : (
            <ProductSwitcher
              current={CURRENT_PRODUCT}
              products={switcherProducts(features?.products)}
              onNavigate={(product, event) => {
                // 이 앱 안의 이동은 라우터로 — 전체 새로 고침을 피한다. 수정 키·가운데 클릭(새 탭·새 창)은
                // DS(0.19.1~)가 이 콜백을 부르지 않고 앵커 기본 동작에 맡긴다.
                if (product.id === CURRENT_PRODUCT) {
                  event.preventDefault();
                  navigate("/home");
                }
              }}
            />
          )}
        </>
      }
      actions={
        <>
          {/* 공개 문서 인스턴스임을 상단바에서 한 번에 알린다 — 편집 버튼이 없는 이유의 설명이다 */}
          {readOnly ? (
            <Badge appearance="neutral">읽기 전용 문서</Badge>
          ) : null}
          {/* 알림 — 미읽음 배지 + 알림함 팝오버(멘션/관심 페이지 업데이트/댓글) */}
          {readOnly ? null : <NotificationBell />}
          {/* 설정 — 드롭다운 골격. 하위 항목은 결정 대기 상태라 자리만 잡아 둔다.
            * 읽기 전용에서는 서버에 무언가를 쓰는 항목(알림 설정·관리자)만 빼고, 이 브라우저에만
            * 저장되는 테마·단축키는 남긴다 — 공개 문서도 다크 모드로 읽을 수 있어야 한다. */}
          <Dropdown
            trigger={
              <Button variant="ghost" iconOnly aria-label="설정" title="설정">
                <Settings size={18} aria-hidden="true" />
              </Button>
            }
            items={[
              // 설정 항목은 아이콘 · 제목 · 한 줄 설명 구조다(SettingsItem과 같은 규칙)
              {
                label: theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환",
                description: "화면 색을 바꿉니다. 이 브라우저에만 저장됩니다",
                icon: theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />,
                onSelect: toggle,
              },
              ...(readOnly
                ? []
                : [{
                    label: "일반 설정",
                    description: "화면 환경과 개인 기본 설정을 관리합니다",
                    icon: <SlidersHorizontal size={16} aria-hidden="true" />,
                    onSelect: () => navigate("/settings/general"),
                  }]),
              ...(readOnly
                ? []
                : [
                    {
                      label: "알림 설정",
                      description: "어떤 알림을 이메일로도 받을지 고릅니다",
                      icon: <Bell size={16} aria-hidden="true" />,
                      onSelect: () => navigate("/settings/notifications"),
                    },
                  ]),
              {
                label: "빠른 검색·명령",
                description: `문서·스페이스·명령을 한 곳에서 (${commandPaletteShortcutLabel().join("+")})`,
                icon: <Search size={16} aria-hidden="true" />,
                onSelect: () => {
                  setPaletteLoaded(true);
                  setPaletteOpen(true);
                },
              },
              {
                label: "단축키 도움말",
                description: "키보드로 빠르게 다니는 법",
                icon: <Keyboard size={16} aria-hidden="true" />,
                onSelect: () => setShortcutHelpOpen(true),
              },
              // 전역 관리자에게만 보인다 — 아닌 사람에게 띄우면 눌러도 "권한 없음"만 나온다
              ...(isGlobalAdmin
                ? [
                    {
                      label: "사용자·팀",
                      description: "사람을 초대하고 팀과 전역 역할을 관리합니다",
                      icon: <Users size={16} aria-hidden="true" />,
                      onSelect: () => navigate("/admin/org"),
                    },
                    // 통합 검색이 꺼진 설치에는 색인이 없다 — 항목을 남기면 죽은 화면으로 안내한다
                    ...(reindexAvailable
                      ? [
                          {
                            label: "검색 색인 관리",
                            description: "검색 색인 상태를 보고 다시 만듭니다",
                            icon: <Database size={16} aria-hidden="true" />,
                            onSelect: () => navigate("/admin/search"),
                          },
                        ]
                      : []),
                    {
                      label: "스페이스 삭제 기록",
                      description: "지워진 스페이스와 누가 지웠는지",
                      icon: <ScrollText size={16} aria-hidden="true" />,
                      onSelect: () => navigate("/admin/audit"),
                    },
                    {
                      label: "마이그레이션",
                      description: "컨플루언스 Data Center 스페이스를 옮깁니다",
                      icon: <DatabaseBackup size={16} aria-hidden="true" />,
                      onSelect: () => navigate("/admin/migrations"),
                    },
                  ]
                : []),
            ]}
          />
          {paletteLoaded ? (
            <Suspense fallback={null}>
              <CommandPaletteHost
                open={paletteOpen}
                onOpenChange={setPaletteOpen}
                spaces={spaces}
                currentSpaceId={currentSpaceId}
                readOnly={readOnly}
                theme={theme}
                onToggleTheme={toggle}
                onShowShortcuts={() => setShortcutHelpOpen(true)}
                onCreatePage={readOnly ? undefined : onCreatePage}
                onCreateSpace={readOnly ? undefined : onCreateSpace}
              />
            </Suspense>
          ) : null}
          {shortcutHelpOpen ? (
            <Suspense fallback={
              <Modal open onOpenChange={setShortcutHelpOpen} title="단축키 도움말">
                <SkeletonLines label="도움말 불러오는 중" widths={["55%", "70%", "48%", "62%", "40%"]} />
              </Modal>
            }>
              <ShortcutHelpModal open onOpenChange={setShortcutHelpOpen} />
            </Suspense>
          ) : null}
          {/* 사용자 — 아바타 드롭다운(이름·로그아웃) */}
          {me ? (
            <Dropdown
              trigger={
                <button type="button" className="wiki-user-menu-trigger" aria-label="사용자 메뉴">
                  <Avatar className="wiki-user-avatar" name={me.name} size="medium" />
                </button>
              }
              items={[
                // 이름 항목 = 내 프로필(F-07, 컨플루언스 아바타 메뉴의 Profile)
                {
                  label: authUser?.name ?? authUser?.email ?? me.name,
                  description: "내 프로필 보기",
                  icon: <UserRound size={16} aria-hidden="true" />,
                  onSelect: () => navigate(personPath(me.id)),
                },
                /* 토큰 관리 화면은 계정 포털(myFront `/app`)에 있다 — 같은 오리진이지만 다른
                 * SPA라 라우터가 아니라 전체 이동이다. 이 메뉴는 아바타(=로그인 사용자)가 있을
                 * 때만 뜨므로 읽기 전용 인스턴스에는 애초에 나타나지 않는다. */
                {
                  label: "API 토큰",
                  description: "스크립트·CI에서 쓰는 개인 토큰 관리",
                  icon: <KeyRound size={16} aria-hidden="true" />,
                  onSelect: () => window.location.assign("/app/tokens"),
                },
                ...(authUser
                  ? [{
                      label: "로그아웃",
                      description: "이 기기에서 로그아웃합니다",
                      icon: <LogOut size={16} aria-hidden="true" />,
                      onSelect: () => void logout(),
                    }]
                  : []),
              ]}
            />
          ) : null}
        </>
      }
    />
  );
}
