import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import * as store from "../features/wiki/store/wikiStore";
import { createSeedData } from "../mock/seed";
import { pollDelay } from "../features/wiki/pages/MigrationJobPage";

/**
 * 이관 상세의 장애 경로(W41, Codex 리뷰 68 P2) — 상태 조회가 실패하는 경우.
 * 목업은 실패를 만들 수 없으므로 `getMigrationStatus`만 갈아 끼울 수 있게 모듈을 감싼다(나머지는 실제 목업).
 */
const statusFailures = { remaining: 0 };

vi.mock("../features/wiki/store/wikiStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../features/wiki/store/wikiStore")>();
  return {
    ...actual,
    getMigrationStatus: vi.fn(async (id: string) => {
      if (statusFailures.remaining > 0) {
        statusFailures.remaining -= 1;
        throw new Error("이관 서비스에 연결할 수 없습니다");
      }
      return actual.getMigrationStatus(id);
    }),
  };
});

beforeEach(() => {
  localStorage.clear();
  store.__resetForTest();
  localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
  statusFailures.remaining = 0;
  vi.mocked(store.getMigrationStatus).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

async function settle() {
  for (let hop = 0; hop < 4; hop += 1) {
    await act(async () => {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      else await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

function pagesLine(): string {
  const label = screen.getByText("페이지", { selector: ".migration-progress-label" });
  return label.parentElement!.textContent!.replace(/^페이지/, "");
}

async function runningDcJob() {
  const job = await store.createMigrationJob({
    provider: "CONFLUENCE_DC",
    targetSpaceId: "sp1",
    mode: "IMPORT",
    source: { baseUrl: "https://confluence.example.com", spaceKey: "DOCS", token: "pat" },
  });
  await store.discoverMigrationJob(job.id);
  await store.getMigrationStatus(job.id);
  await store.startMigrationJob(job.id);
  return job;
}

describe("W41 이관 상세 — 상태 조회 장애", () => {
  it("폴링 간격은 실패할수록 늘고 상한에서 멈춘다", () => {
    expect([0, 1, 2, 3, 4, 9].map(pollDelay)).toEqual([5000, 10000, 20000, 40000, 80000, 80000]);
  });

  it("첫 상태 조회가 실패하면 스켈레톤에 머물지 않고 오류와 다시 시도를 보인다", async () => {
    const user = userEvent.setup();
    const job = await runningDcJob();
    statusFailures.remaining = 1;

    renderApp(`/admin/migrations/${job.id}`);

    expect(await screen.findByRole("heading", { name: "마이그레이션을 불러올 수 없습니다" })).toBeInTheDocument();
    expect(screen.getByText("이관 서비스에 연결할 수 없습니다")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("heading", { level: 1, name: "DOCS 이관" })).toBeInTheDocument();
  });

  /** 한 번의 일시 실패로 폴링이 영영 멈추면 도는 잡이 화면에서 멈춘 것처럼 보인다. */
  it("폴링 중 일시 실패가 나면 오류를 보이고 늘린 간격으로 다시 물어 회복한다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const job = await runningDcJob();
    renderApp(`/admin/migrations/${job.id}`);
    await settle();
    expect(pagesLine()).toBe("3 / 12건 (25%)");

    statusFailures.remaining = 1;
    await advance(5000);
    expect(screen.getByText("이관 서비스에 연결할 수 없습니다")).toBeInTheDocument();
    const calls = vi.mocked(store.getMigrationStatus).mock.calls.length;

    // 다음 시도는 5초가 아니라 10초 뒤다
    await advance(5000);
    expect(vi.mocked(store.getMigrationStatus).mock.calls.length).toBe(calls);
    await advance(5000);
    expect(vi.mocked(store.getMigrationStatus).mock.calls.length).toBe(calls + 1);
    expect(screen.queryByText("이관 서비스에 연결할 수 없습니다")).not.toBeInTheDocument();
    // 회복 뒤에는 원래 간격(속도 제한 틱 → 다음 폴링에 6건)
    await advance(5000);
    expect(pagesLine()).toBe("6 / 12건 (50%)");
  });
});
