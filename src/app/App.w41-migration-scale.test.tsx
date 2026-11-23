import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import { __resetForTest, createMigrationJob, skipMigrationItems } from "../features/wiki/store/wikiStore";
import { createSeedData } from "../mock/seed";
// 가짜 타이머는 지연 라우트의 모듈 로드까지 기다리지 않는다 — 화면 모듈을 미리 읽는다.
import "../features/wiki/pages/MigrationJobPage";
import "../features/wiki/pages/MigrationNewPage";

beforeEach(() => {
  localStorage.clear();
  __resetForTest();
  localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
});

/**
 * 이관 2TB+ 관리 화면(W41, WIKI-2 W-F).
 *
 * 목업 SITE 시나리오(컨플 XML 백업): 페이지 300만·첨부 2,000만·1.8TB. 발견은 두 폴링, 시작 뒤 폴링마다 25만 건,
 * 세 번째 폴링은 스테이징 용량으로 멈춘다. 데드레터는 997번째마다(코드 2종), 이슈 표본은 코드마다 1,000건.
 * 수백만 행을 화면이 전량 읽지 않는지(키셋 "더 보기")·폴링이 상태 하나만인지·숨은 탭에서 멈추는지를 본다.
 */

async function settle() {
  for (let hop = 0; hop < 4; hop += 1) {
    await act(async () => {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      else await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function pollOnce() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  await settle();
}

function pipelineUser() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

function pagesLine(): string {
  const label = screen.getByText("페이지", { selector: ".migration-progress-label" });
  return label.parentElement!.textContent!.replace(/^페이지/, "");
}

async function siteJob(propagateDeletes: "REPORT" | "TRASH" = "TRASH") {
  return createMigrationJob({
    provider: "CONFLUENCE_ARCHIVE",
    mode: "IMPORT",
    targetSpaceId: "sp1",
    sourceInstanceId: "wiki.example.com",
    location: { kind: "MOUNT", path: "confluence/site-backup-2026-11.zip" },
    options: { historyVersions: 10, propagateDeletes },
  });
}

/** 상세를 열고 발견(두 폴링) → 시작. 시작 직후 첫 폴링으로 25만 건이 끝나 있다. */
async function openAndStart(user: ReturnType<typeof userEvent.setup>, jobId: string) {
  renderApp(`/admin/migrations/${jobId}`);
  await settle();
  expect(screen.getByRole("heading", { level: 1, name: "site-backup-2026-11.zip 이관" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /원본 발견/ }));
  await settle();
  await pollOnce();
  expect(screen.getByText(/3,000,000건/, { selector: ".migration-progress-discovery" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^시작/ }));
  await settle();
}

describe("W41 이관 마법사 — 아카이브·노션 원본", () => {
  it("컨플 XML 백업: 서버 경로에서 zip을 고르고 점검(스테이징·저장소·원본 판별)을 통과해 새 스페이스로 만든다", async () => {
    const user = userEvent.setup();
    renderApp("/admin/migrations/new");
    await screen.findByRole("heading", { level: 1, name: "새 마이그레이션" });

    await user.click(screen.getByRole("radio", { name: /컨플루언스 XML 백업/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));

    // 브라우저 업로드 칸은 없다 — 서버 원본 디렉터리에서 고른다(AC-F.2)
    expect(document.querySelector('input[type="file"]')).toBeNull();
    await user.click(await screen.findByRole("radio", { name: /site-backup-2026-11\.zip/ }));
    expect(screen.getByText(/고른 파일 1개 · 1\.8TB/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled(); // 원본 식별자 필수
    await user.type(screen.getByLabelText("원본 식별자"), "wiki.example.com");
    await user.click(screen.getByRole("button", { name: "다음" }));

    const checks = await screen.findByRole("table", { name: "점검 결과" });
    expect(within(checks).getByText(/스테이징 볼륨 여유 412GB/)).toBeInTheDocument();
    expect(within(checks).getByText(/presigned 파트/)).toBeInTheDocument();
    expect(within(checks).getAllByText("통과").length).toBeGreaterThan(0);
    expect(screen.getByText("컨플루언스 XML 백업 · 지원")).toBeInTheDocument();
    expect(screen.getByText("빌드 번호")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "다음" }));

    await user.click(screen.getByRole("radio", { name: "새 스페이스 만들기" }));
    await user.type(screen.getByLabelText("새 스페이스 키"), "ENG");
    await user.type(screen.getByLabelText("새 스페이스 이름"), "엔지니어링");
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(screen.getByRole("radio", { name: /실제 이관/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));

    const summary = screen.getByLabelText("만들 잡 요약");
    expect(within(summary).getByText("새 스페이스 엔지니어링 (ENG)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /마이그레이션 만들기/ }));

    expect(await screen.findByRole("heading", { level: 1, name: "site-backup-2026-11.zip 이관" })).toBeInTheDocument();
    expect(screen.getByText(/대상 엔지니어링/)).toBeInTheDocument();

    // 셸의 스페이스 목록도 새로 읽었다 — 새로고침 없이 디렉터리에 새 스페이스가 보이고 열린다
    await user.click(screen.getByRole("link", { name: "모든 스페이스 보기" }));
    await user.click(await screen.findByRole("button", { name: "엔지니어링 (ENG)" }));
    expect(await screen.findByText("ENG", { selector: ".space-overview-key" })).toBeInTheDocument();
  });

  /** 점검은 그 생성 본문에만 유효하다 — 원본·이력 판 수를 바꾸면 단계를 건너뛰어도 다시 점검해야 만든다. */
  it("점검 뒤 원본이나 이력 판 수를 바꾸면 확인 단계로 건너뛰지 못하고 다시 점검해야 만든다", async () => {
    const user = userEvent.setup();
    renderApp("/admin/migrations/new");
    await screen.findByRole("heading", { level: 1, name: "새 마이그레이션" });

    await user.click(screen.getByRole("radio", { name: /컨플루언스 XML 백업/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("radio", { name: /site-backup-2026-11.zip/ }));
    await user.type(screen.getByLabelText("원본 식별자"), "wiki.example.com");
    await user.click(screen.getByRole("button", { name: "다음" }));
    expect(await screen.findByText("점검을 통과했습니다.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("combobox", { name: "대상 스페이스" }));
    await user.click(await screen.findByRole("option", { name: /개발 위키/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("button", { name: /마이그레이션 만들기/ })).toBeEnabled();

    // ① 원본을 바꾸면 확인·대상 단계로 바로 건너뛸 수 없다
    await user.click(screen.getByRole("button", { name: "원본" }));
    await user.click(await screen.findByRole("radio", { name: /space-ENG-2026-11.zip/ }));
    expect(screen.getByRole("button", { name: "확인" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "대상" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "다음" }));
    expect(await screen.findByText("점검을 통과했습니다.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "확인" })).toBeEnabled();

    // ② 점검 뒤 이력 판 수를 바꾸면 확인 단계에서 만들 수 없고 다시 점검으로 안내한다
    await user.click(screen.getByRole("button", { name: "실행 방식" }));
    const history = screen.getByLabelText("이력 판 수");
    await user.clear(history);
    await user.type(history, "20");
    await user.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByText(/다시 점검해야 만들 수 있습니다/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /마이그레이션 만들기/ })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "다시 점검하기" }));
    expect(await screen.findByText("점검을 통과했습니다.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "확인" }));
    expect(screen.queryByText(/다시 점검해야 만들 수 있습니다/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /마이그레이션 만들기/ })).toBeEnabled();
  });

  it("노션 Markdown 내보내기는 점검에서 막혀 다음으로 가지 못한다", async () => {
    const user = userEvent.setup();
    renderApp("/admin/migrations/new");
    await screen.findByRole("heading", { level: 1, name: "새 마이그레이션" });

    await user.click(screen.getByRole("radio", { name: /노션 HTML 내보내기/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("checkbox", { name: /markdown-export-2026-10\.zip/ }));
    await user.type(screen.getByLabelText("원본 식별자"), "ws-1");
    await user.click(screen.getByRole("button", { name: "다음" }));

    expect(await screen.findByText(/차단 항목이 있어 진행할 수 없습니다/)).toBeInTheDocument();
    expect(screen.getByText(/HTML로 다시 내보내세요/, { selector: "td" })).toBeInTheDocument();
    expect(screen.getByText("차단")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("Cloud 백업은 주의(best-effort) 경고와 함께 통과하고, 원본을 바꾸면 점검을 다시 해야 한다", async () => {
    const user = userEvent.setup();
    renderApp("/admin/migrations/new");
    await screen.findByRole("heading", { level: 1, name: "새 마이그레이션" });

    await user.click(screen.getByRole("radio", { name: /컨플루언스 Cloud 백업 zip/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("radio", { name: /cloud-backup-2026-10\.zip/ }));
    await user.type(screen.getByLabelText("원본 식별자"), "acme.atlassian.net");
    await user.click(screen.getByRole("button", { name: "다음" }));

    expect(await screen.findByText(/Cloud 백업은 best-effort입니다/)).toBeInTheDocument();
    expect(screen.getByText("주의")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "원본" }));
    await user.click(await screen.findByRole("radio", { name: /space-ENG-2026-11\.zip/ }));
    // 다른 원본의 점검 결과는 버려진다 — 점검 단계로 건너뛸 수 없다
    expect(screen.getByRole("button", { name: "점검" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "점검" }));
    expect(await screen.findByText("점검을 통과했습니다.")).toBeInTheDocument();
    expect(screen.queryByText(/Cloud 백업은 best-effort입니다/)).not.toBeInTheDocument();
  });
});

describe("W41 이관 스페이스 키 — 원본 그대로", () => {
  /** 컨플 키("TEAM_A2")가 대문자·숫자·밑줄 그대로 스페이스 키가 된다 — 경로는 id라 키 모양과 무관하게 열린다. */
  it("대문자·숫자·밑줄 키 스페이스가 디렉터리에 그대로 보이고 열린다", async () => {
    const user = userEvent.setup();
    const job = await createMigrationJob({
      provider: "CONFLUENCE_ARCHIVE",
      mode: "IMPORT",
      sourceInstanceId: "wiki.example.com",
      location: { kind: "MOUNT", path: "confluence/site-backup-2026-11.zip" },
      spaceMappings: [{ sourceSpaceKey: "*", createSpace: { key: "TEAM_A2", name: "팀 A 위키" } }],
    });
    renderApp("/spaces");
    const card = await screen.findByRole("button", { name: "팀 A 위키 (TEAM_A2)" });
    await user.click(card);
    expect(await screen.findByText("TEAM_A2", { selector: ".space-overview-key" })).toBeInTheDocument();
    expect(job.targetSpaceId).toBeTruthy();
  });
});

describe("W41 이관 상세 — 300만 항목", () => {
  it("상태만 폴링해 항목·바이트 진행률·처리율·남은 시간을 보이고, 스테이징이 차면 배너로 알린다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);

    expect(pagesLine()).toBe("249,750 / 3,000,000건 (8%) · 데드레터 250건 · 보류 500건");
    const blobs = screen.getByText("첨부", { selector: ".migration-progress-label" }).parentElement!.textContent;
    expect(blobs).toBe("첨부1,666,662 / 20,000,000개 · 151GB / 1.8TB (8%) · 데드레터 4개");
    expect(screen.getByText("처리율").nextElementSibling?.textContent).toBe("초당 150개 · 100MB/s");
    expect(screen.getByText("남은 시간").nextElementSibling?.textContent).toMatch(/^약 (\d+일 )?\d+시간/);

    await pollOnce();
    expect(pagesLine()).toMatch(/^499,499 \/ 3,000,000건/);
    await pollOnce();
    expect(screen.getByText(/스테이징 용량이 차 첨부 전송을 잠시 멈췄습니다 — 사용 50GB \/ 상한 50GB/)).toBeInTheDocument();
    expect(screen.getByText("처리율").nextElementSibling?.textContent).toBe("초당 0개 · 0B/s");
    await pollOnce();
    expect(screen.queryByText(/스테이징 용량이 차/)).not.toBeInTheDocument();
  });

  it("일시정지하면 진행이 멈추고 재개하면 잇는다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);

    await user.click(screen.getByRole("button", { name: /일시정지/ }));
    await settle();
    expect(screen.getByText(/관리자가 일시정지했습니다/)).toBeInTheDocument();
    expect(screen.getByText("일시정지", { selector: ".migration-value" })).toBeInTheDocument();
    await pollOnce();
    await pollOnce();
    expect(pagesLine()).toMatch(/^249,750 \//);

    await user.click(screen.getByRole("button", { name: /재개/ }));
    await settle();
    expect(pagesLine()).toMatch(/^499,499 \//);
  });

  /** 화면을 열어 둔 채 다른 탭으로 가면 서버를 두드리지 않는다 — 돌아오면 기다리지 않고 한 번 묻는다. */
  it("탭이 숨으면 폴링을 멈추고 다시 보이면 바로 갱신한다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);
    expect(pagesLine()).toMatch(/^249,750 \//);

    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await pollOnce();
    await pollOnce();
    expect(pagesLine()).toMatch(/^249,750 \//);

    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();
    expect(pagesLine()).toMatch(/^499,499 \//);
  });

  it("이슈 탭은 집계 뒤 코드별 표본을 키셋으로 — 표본 상한을 넘은 수는 따로 말한다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);

    await user.click(screen.getByRole("tab", { name: "이슈" }));
    await settle();
    const summary = screen.getByRole("table", { name: "이슈 집계" });
    expect(within(summary).getByText("20,833건")).toBeInTheDocument(); // AUTHOR_UNMAPPED 전체 건수

    await user.click(screen.getByRole("button", { name: "AUTHOR_UNMAPPED 표본 보기" }));
    await settle();
    expect(screen.getByText(/나머지 19,833건은 수만 셉니다/)).toBeInTheDocument();
    expect(screen.getByText("1,000건 중 50건 표시")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "더 보기" }));
    await settle();
    expect(screen.getByText("1,000건 중 100건 표시")).toBeInTheDocument();
    const samples = screen.getByRole("table", { name: "AUTHOR_UNMAPPED 표본" });
    expect(within(samples).getAllByRole("row")).toHaveLength(101);
  });

  it("실패 항목은 키셋 더 보기로 읽고, 코드 일괄 재시도·사유 있는 건너뛰기를 한다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);

    await user.click(screen.getByRole("tab", { name: "실패 항목" }));
    await settle();
    expect(screen.getByText("250건 중 50건 표시")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "더 보기" }));
    await settle();
    expect(screen.getByText("250건 중 100건 표시")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "오류 코드" }));
    await settle();
    await user.click(screen.getByRole("option", { name: "ATTACHMENT_TOO_LARGE" }));
    await settle();
    // 코드로 거르면 서버가 전체 수를 모른다(-1) — 보인 수만 말한다
    expect(screen.getByText("50건 표시")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "ATTACHMENT_TOO_LARGE 전부 건너뛰기" }));
    await settle();
    const dialog = screen.getByRole("dialog", { name: "항목 건너뛰기" });
    const confirm = within(dialog).getByRole("button", { name: "건너뛰기" });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText("사유"), "원본 50GB 초과 — 별도 전달");
    await user.click(confirm);
    await settle();
    // 입력하는 동안에도 폴링이 돌아 처리 범위가 늘 수 있다 — 수는 그 시점의 데드레터 수다
    expect(screen.getByText(/^[\d,]+건을 건너뛰었습니다$/)).toBeInTheDocument();
    expect(pagesLine()).toMatch(/건너뜀 [\d,]+건/);

    await user.click(screen.getByRole("combobox", { name: "오류 코드" }));
    await settle();
    await user.click(screen.getByRole("option", { name: "ARCHIVE_ENTRY_MISSING" }));
    await settle();
    await user.click(screen.getByRole("button", { name: "ARCHIVE_ENTRY_MISSING 전부 재시도" }));
    await settle();
    expect(screen.getByText(/^[\d,]+건을 다시 시도합니다$/)).toBeInTheDocument();
    expect(screen.getByText("조건에 맞는 항목이 없습니다.")).toBeInTheDocument();
  });

  it("끝나면 대조 리포트가 설명되지 않은 차이를 보이고 CSV를 내려받는다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);

    await user.click(screen.getByRole("tab", { name: "대조 리포트" }));
    await settle();
    expect(screen.getByText("아직 대조할 수 없습니다")).toBeInTheDocument();

    for (let tick = 0; tick < 12; tick += 1) await pollOnce();
    expect(screen.getByText("실패", { selector: ".migration-value" })).toBeInTheDocument();
    // 서버가 비동기로 계산한다 — 계산 중 표시 뒤 탭이 몇 초 뒤 다시 묻는다
    expect(screen.getByRole("table", { name: "대조 리포트" })).toHaveAttribute("aria-busy", "true");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await settle();
    expect(screen.getByText(/설명되지 않은 차이 2건\(RECONCILIATION_GAP\)/)).toBeInTheDocument();
    const recon = screen.getByRole("table", { name: "대조 리포트" });
    expect(within(recon).getByText("3,000,000")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /CSV 내려받기/ }));
    await settle();
    expect(screen.getByText(`migration-${job.id}-reconciliation.csv을 내려받았습니다`)).toBeInTheDocument();
  });

  it("델타 실행 뒤 삭제 후보가 대량 삭제 기준을 넘으면 확인 체크 없이는 전체 승인되지 않는다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);
    for (let tick = 0; tick < 12; tick += 1) await pollOnce();

    await user.click(screen.getByRole("tab", { name: "실행 이력·델타" }));
    await settle();
    expect(screen.getByText("삭제 후보가 없습니다")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "델타 실행" }));
    await settle();
    expect(screen.getByText("델타 실행을 시작했습니다")).toBeInTheDocument();
    await pollOnce();
    await pollOnce();
    await settle();

    const runs = screen.getByRole("table", { name: "실행 이력" });
    expect(within(runs).getByText("델타(변경분)")).toBeInTheDocument();
    expect(within(runs).getByText("30,000건")).toBeInTheDocument();
    expect(screen.getByText(/삭제 후보 4,200건이 대량 삭제 기준\(1,000건\)을 넘습니다/)).toBeInTheDocument();
    expect(screen.getByText("4,200건 중 50건 표시")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "전체 승인" }));
    await settle();
    const dialog = screen.getByRole("dialog", { name: "삭제 후보 4,200건을 모두 승인할까요?" });
    await user.click(within(dialog).getByRole("button", { name: "모두 휴지통으로" }));
    await settle();
    // 확인 체크 전에는 아무 일도 없다
    expect(screen.queryByText(/위키 휴지통으로 보냈습니다/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("checkbox", { name: /대량 삭제\(1,000건 초과\)임을 확인했습니다/ }));
    await user.click(within(dialog).getByRole("button", { name: "모두 휴지통으로" }));
    await settle();
    expect(screen.getByText("4,200건을 위키 휴지통으로 보냈습니다")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "원본 삭제 후보" })).getAllByText("휴지통으로 보냄").length).toBe(50);
  });

  /** 첨부만 실패한 잡은 경고 완료 — 실패한 첨부 수를 보이고, 고른 것·전부를 확인 뒤 다시 시도한다(BE1 8031360). */
  it("경고 완료 화면이 실패한 첨부 N건을 보이고, 첨부 탭에서 선택·전체 재시도로 되살린다", async () => {
    const user = pipelineUser();
    const job = await siteJob();
    await openAndStart(user, job.id);
    for (let tick = 0; tick < 12; tick += 1) await pollOnce();
    // 문서 데드레터는 승인된 손실로 건너뛴다 — 남는 건 첨부 데드레터 50건
    await skipMigrationItems(job.id, { filter: { status: "DEAD_LETTER" } }, "원본 손상");
    await pollOnce();
    // 끝난 잡은 폴링하지 않으니 화면을 다시 연다
    cleanup();
    renderApp(`/admin/migrations/${job.id}`);
    await settle();

    expect(screen.getByText(/경고와 함께 완료 — 실패한 첨부 50건/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "첨부 보기" }));
    await settle();
    // 실패 목록부터 열린다
    expect(screen.getByRole("combobox", { name: "상태" })).toHaveTextContent("데드레터");
    expect(screen.getByText("50개 중 50개 표시")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "첨부-400000.png 선택" }));
    await user.click(screen.getByRole("button", { name: "선택 첨부 재시도 (1)" }));
    await settle();
    const one = screen.getByRole("dialog", { name: "고른 첨부 1건을 다시 시도할까요?" });
    await user.click(within(one).getByRole("button", { name: "재시도" }));
    await settle();
    expect(screen.getByText("첨부 1건을 다시 시도합니다")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "실패한 첨부 전부 재시도" }));
    await settle();
    const all = screen.getByRole("dialog", { name: "실패한 첨부 49건을 모두 다시 시도할까요?" });
    await user.click(within(all).getByRole("button", { name: "재시도" }));
    await settle();
    expect(screen.getByText("첨부 49건을 다시 시도합니다")).toBeInTheDocument();

    // 다시 돌고(RUNNING) 다음 폴링에 첨부가 다 옮겨진다 — 문서를 건너뛴 손실이 남아 경고 완료, 첨부 배너는 사라진다
    await pollOnce();
    expect(screen.getByText("경고와 함께 완료", { selector: ".migration-value" })).toBeInTheDocument();
    expect(screen.queryByText(/실패한 첨부 [\d,]+건/)).not.toBeInTheDocument();
    expect(screen.getByText("조건에 맞는 첨부가 없습니다.")).toBeInTheDocument();
  });

  it("삭제 전파가 꺼진 잡은 승인 버튼 없이 보고만 한다", async () => {
    const user = pipelineUser();
    const job = await siteJob("REPORT");
    await openAndStart(user, job.id);

    await user.click(screen.getByRole("tab", { name: "실행 이력·델타" }));
    await settle();
    expect(screen.getByText(/원본 삭제를 보고만 합니다/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "델타 실행" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "전체 승인" })).not.toBeInTheDocument();
  });
});
