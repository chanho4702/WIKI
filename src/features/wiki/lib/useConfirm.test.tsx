import { describe, expect, it } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useConfirm, type AskConfirm } from "./useConfirm";

/*
 * WIKI-4 Codex 리뷰 — DS 확인 대화상자는 화면을 멈추지 않으므로
 * (1) 겹친 질문은 덮어쓰지 않고 줄을 세워 각 답이 화면에 보이던 질문에 묶이고,
 * (2) resetKey가 바뀌면 남은 질문이 모두 거절로 끝나야 한다.
 */

let ask: AskConfirm = async () => false;

function Harness({ resetKey }: { resetKey?: string }) {
  const confirm = useConfirm(resetKey);
  ask = confirm.ask;
  return <>{confirm.dialog}</>;
}

describe("useConfirm", () => {
  it("겹친 질문은 줄을 선다 — 첫 답은 첫 질문에, 다음 질문은 그 뒤에 보인다", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    act(() => {
      first = ask({ title: "A 이동" });
      second = ask({ title: "B 이동" });
    });

    // 먼저 온 질문이 보인다 — 두 번째가 덮어쓰지 않는다
    const dialogA = await screen.findByRole("dialog", { name: "A 이동" });
    await user.click(within(dialogA).getByRole("button", { name: "확인" }));
    await expect(first).resolves.toBe(true);

    const dialogB = await screen.findByRole("dialog", { name: "B 이동" });
    await user.click(within(dialogB).getByRole("button", { name: "취소" }));
    await expect(second).resolves.toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("resetKey가 바뀌면 남은 질문을 모두 거절로 닫는다", async () => {
    const view = render(<Harness resetKey="A" />);
    let pending!: Promise<boolean>;
    let queued!: Promise<boolean>;
    act(() => {
      pending = ask({ title: "A 휴지통 비우기" });
      queued = ask({ title: "A 다른 질문" });
    });
    expect(await screen.findByRole("dialog", { name: "A 휴지통 비우기" })).toBeInTheDocument();

    view.rerender(<Harness resetKey="B" />);

    await expect(pending).resolves.toBe(false);
    await expect(queued).resolves.toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("화면이 사라지면 기다리던 질문은 거절로 끝난다", async () => {
    const view = render(<Harness />);
    let pending!: Promise<boolean>;
    act(() => {
      pending = ask({ title: "삭제할까요?" });
    });
    await screen.findByRole("dialog", { name: "삭제할까요?" });
    view.unmount();
    await expect(pending).resolves.toBe(false);
  });
});
