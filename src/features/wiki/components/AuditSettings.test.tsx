import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as store from "../store/wikiStore";
import type { AuditEntry, AuditFeedResult } from "../store/types";
import { AuditSettings } from "./AuditSettings";

function entry(id: string, minute: number, label: string): AuditEntry {
  return {
    id,
    action: "PAGE_DELETED",
    targetType: "PAGE",
    targetId: null,
    targetLabel: label,
    detail: null,
    actorId: "u1",
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString(),
  };
}
const feed = (entries: AuditEntry[], page: number, total: number): AuditFeedResult => ({
  entries, page, size: 1, total, truncated: false, legacy: false,
});

afterEach(() => vi.restoreAllMocks());

describe("AuditSettings 스페이스 전환", () => {
  it("다른 스페이스로 바뀐 뒤 도착한 이전 스페이스의 더 보기 응답은 붙이지 않는다", async () => {
    const user = userEvent.setup();
    let releaseOld!: (value: AuditFeedResult) => void;
    vi.spyOn(store, "listGrantAudit").mockResolvedValue([]);
    vi.spyOn(store, "listUsers").mockResolvedValue([]);
    vi.spyOn(store, "listAuditFeed").mockImplementation((...args) => {
      const [spaceId, query] = args;
      if (spaceId === "a" && query?.page === 1) {
        return new Promise((resolve) => {
          releaseOld = resolve;
        });
      }
      return Promise.resolve(
        spaceId === "a" ? feed([entry("a1", 50, "A 첫 기록")], 0, 2) : feed([entry("b1", 40, "B 기록")], 0, 1),
      );
    });
    const view = render(<AuditSettings spaceId="a" />);
    await screen.findByText("A 첫 기록");
    await user.click(screen.getByRole("button", { name: "더 보기" }));

    view.rerender(<AuditSettings spaceId="b" />);
    const table = await screen.findByRole("table", { name: "감사 로그" });
    await within(table).findByText("B 기록");
    await act(async () => releaseOld(feed([entry("a2", 30, "A 둘째 기록")], 1, 2)));

    expect(within(table).queryByText("A 둘째 기록")).not.toBeInTheDocument();
    expect(within(table).queryByText("A 첫 기록")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
  });
});
