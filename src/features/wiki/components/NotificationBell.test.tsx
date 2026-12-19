import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { ToastProvider } from "@chanho/react";
import { NotificationBell } from "./NotificationBell";
import * as store from "../store/wikiStore";
import { __resetForTest, listNotifications } from "../store/wikiStore";
import { createSeedData } from "../../../mock/seed";

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
});
afterEach(() => vi.restoreAllMocks());

function seedNotification() {
  const data = createSeedData();
  data.notifications = [
    {
      id: "n1", userId: "u1", type: "mentioned", pageId: "pg1", spaceId: "sp1",
      pageTitle: "시작하기", actorId: "u2", createdAt: new Date().toISOString(), read: false,
    },
  ];
  localStorage.setItem("wiki.v1", JSON.stringify(data));
}

function renderBell() {
  return render(
    <ToastProvider>
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe("NotificationBell — 알림함", () => {
  it("미읽음이 있으면 배지가 뜨고, 열면 행위자 이름과 페이지 제목이 보인다", async () => {
    seedNotification();
    const user = userEvent.setup();
    renderBell();

    const trigger = await screen.findByRole("button", { name: "알림 1개 안 읽음" });
    await user.click(trigger);

    const popover = await screen.findByRole("dialog", { name: "알림함" });
    expect(popover).toHaveTextContent("시작하기");
    await waitFor(() => expect(popover).toHaveTextContent(/님이 나를 멘션했습니다/));
  });

  it("모두 읽음이 unreadCount를 0으로 만든다", async () => {
    seedNotification();
    const user = userEvent.setup();
    renderBell();

    await user.click(await screen.findByRole("button", { name: "알림 1개 안 읽음" }));
    await user.click(await screen.findByRole("button", { name: "모두 읽음" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "알림" })).toBeInTheDocument());
    expect((await listNotifications()).unreadCount).toBe(0);
  });

  it("알림이 없으면 안내 문구", async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(await screen.findByRole("button", { name: "알림" }));
    expect(await screen.findByText(/멘션되거나 내 페이지가 업데이트되면/)).toBeInTheDocument();
  });

  it("모두 읽음이 실패하면 사유를 토스트로 알리고 배지를 그대로 둔다", async () => {
    seedNotification();
    vi.spyOn(store, "markNotificationsRead").mockRejectedValue(new Error("알림 서비스를 사용할 수 없습니다"));
    const user = userEvent.setup();
    renderBell();

    await user.click(await screen.findByRole("button", { name: "알림 1개 안 읽음" }));
    await user.click(await screen.findByRole("button", { name: "모두 읽음" }));

    expect(await screen.findByText("알림을 읽음으로 표시하지 못했습니다")).toBeInTheDocument();
    expect(screen.getByText("알림 서비스를 사용할 수 없습니다")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "알림 1개 안 읽음" })).toBeInTheDocument();
  });

  it("항목을 눌러 읽음 처리가 실패해도 이동은 하고 실패를 알린다", async () => {
    seedNotification();
    vi.spyOn(store, "markNotificationsRead").mockRejectedValue(new Error("권한이 없습니다."));
    const user = userEvent.setup();
    renderBell();

    await user.click(await screen.findByRole("button", { name: "알림 1개 안 읽음" }));
    const popover = await screen.findByRole("dialog", { name: "알림함" });
    await user.click(await within(popover).findByRole("button", { name: /시작하기/ }));

    expect(await screen.findByText("알림을 읽음으로 표시하지 못했습니다")).toBeInTheDocument();
    expect(screen.getByText("권한이 없습니다.")).toBeInTheDocument();
  });
});
