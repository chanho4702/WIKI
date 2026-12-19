import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Badge, Button, EmptyState, useToast } from "@chanho/react";
import { Bell, BellRing } from "lucide-react";
import type { User } from "../store/types";
import { NOTIFICATION_TYPE_META as TYPE_META } from "./notificationMeta";
import { listUsers, markNotificationsRead } from "../store/wikiStore";
import { useNotificationFeed } from "../lib/useNotificationFeed";
import { relativeTime } from "../lib/relativeTime";
import { useDismissablePopover } from "../lib/useDismissablePopover";
import { errorMessage } from "../lib/useLoad";

/**
 * TopBar 알림 벨 — 미읽음 배지 + 클릭 시 알림함 팝오버.
 * 목록은 마운트·열 때·보이는 탭에서 주기적으로·탭 복귀/창 포커스 때 다시 불러온다
 * (useNotificationFeed — 숨은 탭은 건너뛰고 실패하면 간격을 늘린다. 실시간 푸시는 후속 결정).
 * 항목 클릭 = 해당 알림 읽음 + 페이지로 이동. 행위자 이름은 org 디렉터리(listUsers)로
 * 해석하고 없으면 "사용자 #id" 폴백(작성자 표시와 같은 규칙).
 */
export function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { list, reload } = useNotificationFeed();
  const [users, setUsers] = useState<User[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    reload();
    void listUsers().then(setUsers).catch(() => {}); // 이름은 부가 정보 — 실패하면 `사용자 #id` 폴백
  }, [open, reload]);

  const close = useCallback(() => setOpen(false), []);
  useDismissablePopover({ containerRef, triggerRef, open, onClose: close });

  const actorName = (id: string) => users.find((u) => u.id === id)?.name ?? `사용자 #${id}`;
  const unread = list?.unreadCount ?? 0;

  // 읽음 처리가 실패하면 배지가 줄지 않는다 — 말없이 두면 "눌렀는데 안 읽힌" 상태로 보인다
  const markRead = (ids?: string[]) => {
    void markNotificationsRead(ids).then(reload, (e: unknown) => {
      toast({ title: "알림을 읽음으로 표시하지 못했습니다", description: errorMessage(e), appearance: "danger" });
    });
  };

  const openItem = (id: string, spaceId: string, pageId: string) => {
    markRead([id]);
    setOpen(false);
    if (spaceId) navigate(`/spaces/${spaceId}/pages/${pageId}`);
  };

  return (
    <div className="notification-bell" ref={containerRef}>
      <Button
        ref={triggerRef}
        variant="ghost"
        iconOnly
        aria-label={unread > 0 ? `알림 ${unread}개 안 읽음` : "알림"}
        title="알림"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={18} aria-hidden="true" />
        {/* 미읽음 수는 노랑 포인트(D8) — 수는 버튼 접근 이름이 이미 말하므로 배지는 장식이다 */}
        {unread > 0 ? (
          <Badge appearance="point" className="notification-badge" aria-hidden="true">
            {unread > 9 ? "9+" : unread}
          </Badge>
        ) : null}
      </Button>
      {open ? (
        /* 포털이 아니라 남색 상단바 안에 그려진다 — 상단바가 다시 선언한 크롬 색을 종이 표면 색으로 되돌린다 */
        <div className="notification-popover chanho-surface-reset" role="dialog" aria-label="알림함">
          <div className="notification-popover-head">
            <h3>알림</h3>
            {unread > 0 ? (
              <button
                type="button"
                className="notification-read-all"
                onClick={() => markRead()}
              >
                모두 읽음
              </button>
            ) : null}
          </div>
          {!list || list.items.length === 0 ? (
            <EmptyState
              className="notification-empty"
              icon={<BellRing size={28} aria-hidden="true" />}
              title="새 알림이 없습니다"
              description="멘션되거나 내 페이지가 업데이트되면 여기에 모입니다"
            />
          ) : (
            <ul className="notification-list">
              {list.items.map((n) => {
                const meta = TYPE_META[n.type];
                const Icon = meta.icon;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      className={n.read ? "notification-item" : "notification-item notification-item--unread"}
                      onClick={() => openItem(n.id, n.spaceId, n.pageId)}
                    >
                      <Icon size={16} aria-hidden="true" className="notification-item-icon" />
                      <span className="notification-item-body">
                        <span className="notification-item-title">{n.pageTitle || "삭제된 페이지"}</span>
                        <span className="notification-item-text">{meta.text(actorName(n.actorId))}</span>
                        {/* 공유 메모 — "왜 봐야 하는지"가 곧 이 알림의 내용이다 */}
                        {n.note ? <span className="notification-item-note">“{n.note}”</span> : null}
                      </span>
                      <span className="notification-item-time">{relativeTime(n.createdAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {/* 설정으로 가는 길은 알림함 안에 있어야 한다 — "이거 어떻게 끄지"가 생기는 자리가 여기다 */}
          <div className="notification-popover-foot">
            {/* 벨은 최근 한 쪽만 — 이전 알림·종류별 보기는 전체 화면에서(F-05) */}
            <Link to="/notifications" onClick={() => setOpen(false)}>
              모두 보기
            </Link>
            <Link to="/settings/notifications" onClick={() => setOpen(false)}>
              알림 설정
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
