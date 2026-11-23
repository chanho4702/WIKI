import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp, seedOrgState } from "./testUtils";
import { __resetForTest } from "../features/wiki/store/wikiStore";
import { createSeedData } from "../mock/seed";
// 폴링 테스트의 가짜 타이머는 지연 라우트의 모듈 로드까지 기다리지 않는다.
// 상세·마법사 화면을 미리 읽고, 아래에서는 실제 화면 전환과 잡 상태를 그대로 검증한다.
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
});

/**
 * 컨플루언스 DC 마이그레이션 관리(W29, M1 → WIKI-2 마법사) — `/admin/migrations`.
 *
 * 목업 SMALL 시나리오: 발견 12건(비동기 — 첫 상태 폴링에 끝남) → 상태 폴링마다 3건씩 → 두 번째 폴링은
 * 원본 속도 제한으로 한 틱 쉼 → 경고 2종(`MACRO_OPAQUE`·`ATTACHMENT_NOT_COPIED`) + 데드레터 1건(`DC_NOT_FOUND`).
 * 데드레터가 남으면 잡은 FAILED(누락)로 끝나고, 재시도·건너뛰면 경고 완료가 된다.
 *
 * 파이프라인 테스트는 **가짜 타이머**로 5초 폴링을 흘려보낸다. 가짜 타이머 아래에서는 `findBy*`를 쓰지
 * 않는다 — 클릭 뒤에는 `settle()`로 스토어 promise를 직접 풀고 `getBy*`로 확인한다.
 */

const SPACE_KEY = "DOCS";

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

/** 진행률 판의 페이지 줄 — "페이지" 라벨 뒤 숫자 문장. */
function pagesLine(): string {
  const label = screen.getByText("페이지", { selector: ".migration-progress-label" });
  return label.parentElement!.textContent!.replace(/^페이지/, "");
}

/**
 * 마법사로 DC 잡을 만들어 상세 화면까지 간다. 긴 문자열은 `paste`로 넣는다 — 가짜 타이머 아래에서 한 글자마다
 * 타이머를 돌리면 테스트 예산이 다 간다. 여기서 검증하려는 것은 키 입력이 아니라 파이프라인이다.
 */
async function createJob(user: ReturnType<typeof userEvent.setup>, mode: "시험 실행" | "실제 이관") {
  await user.click(screen.getByRole("button", { name: "새 마이그레이션" }));
  await settle();
  await user.click(screen.getByRole("radio", { name: /컨플루언스 Data Center REST/ }));
  await user.click(screen.getByRole("button", { name: "다음" }));
  await settle();

  await user.click(screen.getByLabelText("원본 컨플루언스 주소"));
  await user.paste("https://confluence.example.com");
  await user.click(screen.getByLabelText("원본 스페이스 키"));
  await user.paste(SPACE_KEY);
  await user.click(screen.getByLabelText("접근 토큰(PAT)"));
  await user.paste("pat-secret");
  await user.click(screen.getByRole("button", { name: "다음" }));
  await settle();

  // 점검 단계에 들어오면 바로 돈다 — 원본 연결·스테이징·위키 저장소
  expect(screen.getByText("점검을 통과했습니다.")).toBeInTheDocument();
  const checks = screen.getByRole("table", { name: "점검 결과" });
  expect(within(checks).getByText(/연결됨 — 스페이스 "제품 문서" · 페이지 12건/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "다음" }));
  await settle();

  await user.click(screen.getByRole("combobox", { name: "대상 스페이스" }));
  await settle();
  await user.click(screen.getByRole("option", { name: /개발 위키/ }));
  await settle();
  await user.click(screen.getByRole("button", { name: "다음" }));
  await settle();

  if (mode === "실제 이관") await user.click(screen.getByRole("radio", { name: /실제 이관/ }));
  await user.click(screen.getByRole("button", { name: "다음" }));
  await settle();
  await user.click(screen.getByRole("button", { name: /마이그레이션 만들기/ }));
  await settle();
  expect(screen.getByRole("heading", { level: 1, name: `${SPACE_KEY} 이관` })).toBeInTheDocument();
}

async function discoverAndStart(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /원본 발견/ }));
  await settle();
  expect(pagesLine()).toBe("0 / 12건 (0%)");

  await user.click(screen.getByRole("button", { name: /^시작/ }));
  await settle();
}

/** 시작 뒤 끝까지: 3 → (속도 제한) → 6 → 9 → 12. */
async function runToEnd() {
  for (let tick = 0; tick < 4; tick += 1) await pollOnce();
}

function pipelineUser() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

describe("W29 마이그레이션 관리 — 새 잡(마법사)", () => {
  it("단계마다 필요한 값이 차기 전에는 다음으로 가지 못한다", async () => {
    const user = userEvent.setup();
    renderApp("/admin/migrations/new");
    await screen.findByRole("heading", { level: 1, name: "새 마이그레이션" });

    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: /컨플루언스 Data Center REST/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));

    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
    await user.type(screen.getByLabelText("원본 컨플루언스 주소"), "https://confluence.example.com");
    await user.type(screen.getByLabelText("원본 스페이스 키"), SPACE_KEY);
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
    await user.type(screen.getByLabelText("접근 토큰(PAT)"), "pat-secret");
    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();
    // 아직 가 보지 않은 단계로는 건너뛰지 못한다
    expect(screen.getByRole("button", { name: "대상" })).toBeDisabled();
  });

  /** 토큰은 가려서 받는다 — 어깨너머로 읽히면 관리자 자격 증명 하나가 통째로 샌다. */
  it("토큰 입력은 가려지고 잡을 만든 뒤 화면 어디에도 남지 않는다", async () => {
    const user = userEvent.setup();
    renderApp("/admin/migrations");
    await screen.findByRole("heading", { level: 1, name: "마이그레이션" });

    await user.click(screen.getByRole("button", { name: "새 마이그레이션" }));
    await user.click(await screen.findByRole("radio", { name: /컨플루언스 Data Center REST/ }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByLabelText("접근 토큰(PAT)")).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("link", { name: /마이그레이션 목록/ }));
    await screen.findByRole("heading", { level: 1, name: "마이그레이션" });

    await createJob(user, "시험 실행");

    expect(document.body.textContent).not.toContain("pat-secret");
  });

  it("만든 잡이 목록에 원본 종류·상태 아이콘과 함께 남는다", async () => {
    const user = userEvent.setup();
    renderApp("/admin/migrations");
    await screen.findByRole("heading", { level: 1, name: "마이그레이션" });
    expect(await screen.findByRole("heading", { name: "아직 마이그레이션이 없습니다" })).toBeInTheDocument();

    await createJob(user, "시험 실행");

    await user.click(screen.getByRole("link", { name: /마이그레이션 목록/ }));
    const table = await screen.findByRole("table", { name: "마이그레이션 잡" });
    expect(within(table).getByText(SPACE_KEY)).toBeInTheDocument();
    expect(within(table).getByText("시험 실행")).toBeInTheDocument();
    expect(within(table).getByText("컨플루언스 DC REST")).toBeInTheDocument();
    // 값은 아이콘 + 텍스트 — 상태 칸에 아이콘(svg)이 함께 있다
    expect(within(table).getByText("대기").querySelector("svg")).not.toBeNull();
  });
});

describe("W29 마이그레이션 관리 — 파이프라인", () => {
  it("발견 → 시작 → 속도 제한 배지 → 진행률 → 데드레터가 남아 실패로 끝난다", async () => {
    const user = pipelineUser();
    renderApp("/admin/migrations");
    await screen.findByRole("heading", { level: 1, name: "마이그레이션" });

    await createJob(user, "실제 이관");

    // 발견 전에는 시작할 것이 없다
    expect(screen.getByRole("button", { name: /^시작/ })).toBeDisabled();
    expect(pagesLine()).toBe("0 / 0건 (0%)");

    await discoverAndStart(user);
    expect(screen.getByText("제품 문서", { exact: false })).toBeInTheDocument();
    expect(pagesLine()).toBe("3 / 12건 (25%)");
    expect(screen.getAllByText("진행 중", { selector: ".migration-value" }).length).toBeGreaterThan(0);

    // 두 번째 폴링 — 원본이 429를 줘 한 틱 쉰다. 배지가 남은 시간을 센다.
    await pollOnce();
    expect(screen.getByText(/원본이 속도를 제한 중 — 45초 후 재개/)).toBeInTheDocument();
    expect(pagesLine()).toBe("3 / 12건 (25%)");

    await pollOnce();
    expect(screen.queryByText(/원본이 속도를 제한 중/)).not.toBeInTheDocument();
    expect(pagesLine()).toBe("6 / 12건 (50%)");
    await pollOnce();
    expect(pagesLine()).toBe("9 / 12건 (75%)");
    await pollOnce();
    expect(pagesLine()).toBe("11 / 12건 (91%) · 데드레터 1건");
    expect(screen.getByText("실패", { selector: ".migration-value" })).toBeInTheDocument();
    // 데드레터가 남은 잡은 "끝났다"고 대상 스페이스로 안내하지 않는다
    expect(screen.queryByText(/이관이 끝났습니다/)).not.toBeInTheDocument();

    // 실패 항목 탭 — 키셋으로 데드레터를 읽는다
    await user.click(screen.getByRole("tab", { name: "실패 항목" }));
    await settle();
    const items = screen.getByRole("table", { name: "이관 항목" });
    expect(within(items).getByText("100012")).toBeInTheDocument();
    expect(within(items).getByText("DC_NOT_FOUND")).toBeInTheDocument();

    // 이슈 탭 — 심각도순, 코드별 건수
    await user.click(screen.getByRole("tab", { name: "이슈" }));
    await settle();
    const issues = screen.getByRole("table", { name: "이슈 집계" });
    const codes = within(issues)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[1].textContent);
    expect(codes).toEqual(["DC_NOT_FOUND", "ATTACHMENT_NOT_COPIED", "MACRO_OPAQUE"]);
    await user.click(screen.getByRole("button", { name: "MACRO_OPAQUE 표본 보기" }));
    await settle();
    expect(within(screen.getByRole("table", { name: "MACRO_OPAQUE 표본" })).getByText("macro:jira")).toBeInTheDocument();
  });

  /** 끝난 뒤에도 계속 물으면 서버만 두드린다 — 끝난 상태에서는 폴링이 멈춰야 한다. */
  it("끝난 뒤에는 더 폴링하지 않는다", async () => {
    const user = pipelineUser();
    renderApp("/admin/migrations");
    await screen.findByRole("heading", { level: 1, name: "마이그레이션" });

    await createJob(user, "실제 이관");
    await discoverAndStart(user);
    await runToEnd();
    expect(pagesLine()).toBe("11 / 12건 (91%) · 데드레터 1건");

    await pollOnce();
    await pollOnce();

    expect(pagesLine()).toBe("11 / 12건 (91%) · 데드레터 1건");
    expect(screen.getByText("남은 시간").nextElementSibling?.textContent).toBe("끝남");
    // 끝난 잡은 취소할 것도 없다 — "더 이상 움직이지 않는다"가 버튼으로도 드러난다
    expect(screen.getByRole("button", { name: /^취소/ })).toBeDisabled();
  });

  it("취소는 확인을 받고, 취소하면 진행이 멈춘다", async () => {
    const user = pipelineUser();
    renderApp("/admin/migrations");
    await screen.findByRole("heading", { level: 1, name: "마이그레이션" });

    await createJob(user, "실제 이관");
    await discoverAndStart(user);
    expect(pagesLine()).toBe("3 / 12건 (25%)");

    await user.click(screen.getByRole("button", { name: /^취소/ }));
    await settle();
    const dialog = screen.getByRole("dialog", { name: "이관을 취소할까요?" });
    await user.click(within(dialog).getByRole("button", { name: "이관 취소" }));
    await settle();
    expect(screen.getByText("취소됨", { selector: ".migration-value" })).toBeInTheDocument();

    await pollOnce();
    await pollOnce();
    expect(pagesLine()).toBe("3 / 12건 (25%)");
  });

  /**
   * 링크 정리 실패는 항목 표에도 이슈 집계에도 없다 — 여기서 안 보여주면 화면 어디에도 없다.
   * 대개 빈 목록이라 없을 때는 섹션째 그리지 않는다.
   */
  it("잡 이슈는 있을 때만 뜨고, 링크 정리를 다시 돌리면 사라진다 — 다시 눌러도 0건", async () => {
    const user = pipelineUser();
    renderApp("/admin/migrations");
    await screen.findByRole("heading", { level: 1, name: "마이그레이션" });

    await createJob(user, "실제 이관");
    expect(screen.queryByRole("table", { name: "잡 이슈" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /링크 정리 다시 실행/ })).not.toBeInTheDocument();

    await discoverAndStart(user);
    await runToEnd();

    const jobIssues = screen.getByRole("table", { name: "잡 이슈" });
    expect(within(jobIssues).getByText("LINK_FIXUP_FAILED")).toBeInTheDocument();
    expect(within(jobIssues).getByText("page:1042")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /링크 정리 다시 실행/ }));
    await settle();
    expect(screen.getByText("링크 정리: 1건 갱신, 0건 실패")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "잡 이슈" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /링크 정리 다시 실행/ }));
    await settle();
    expect(screen.getByText("링크 정리: 0건 갱신, 0건 실패")).toBeInTheDocument();
  });

  /** 데드레터를 재시도해 풀면 완료(변환 경고만으로는 경고 완료가 아니다) — 실제 이관만 대상 스페이스 링크를 띄운다(시험 실행은 갈 곳이 없다). */
  it("데드레터를 재시도하면 완료가 되고, 실제 이관만 대상 스페이스로 안내한다", async () => {
    for (const mode of ["실제 이관", "시험 실행"] as const) {
      localStorage.setItem("wiki.v1", JSON.stringify(createSeedData()));
      __resetForTest();
      const user = pipelineUser();
      const view = renderApp("/admin/migrations");
      await settle();

      await createJob(user, mode);
      await discoverAndStart(user);
      await runToEnd();

      // 마법사 기본값대로 끝나면서 원본 비밀을 파기했다 — 재시도 전에 다시 넣는다
      const credentials = screen.getByRole("form", { name: "원본 자격증명 다시 넣기" });
      await user.click(within(credentials).getByLabelText("원본 자격증명(토큰·비밀 키)"));
      await user.paste("pat-again");
      await user.click(within(credentials).getByRole("button", { name: "다시 넣기" }));
      await settle();
      expect(screen.getByText("원본 자격증명을 다시 넣었습니다")).toBeInTheDocument();
      expect(screen.queryByRole("form", { name: "원본 자격증명 다시 넣기" })).not.toBeInTheDocument();
      expect(document.body.textContent).not.toContain("pat-again");

      await user.click(screen.getByRole("tab", { name: "실패 항목" }));
      await settle();
      await user.click(screen.getByRole("checkbox", { name: "100012 선택" }));
      await user.click(screen.getByRole("button", { name: /선택 재시도/ }));
      await settle();
      expect(screen.getByText("1건을 다시 시도합니다")).toBeInTheDocument();
      // 재시도로 다시 돈다 → 다음 폴링에 풀린다
      await pollOnce();
      // 변환 경고만 남았다 — 문서·첨부 데드레터도 건너뜀도 없으니 완료(BE1 마감 규칙)
      expect(screen.queryByText("실패", { selector: ".migration-value" })).not.toBeInTheDocument();
      expect(screen.queryByText("경고와 함께 완료", { selector: ".migration-value" })).not.toBeInTheDocument();
      expect(screen.getAllByText("완료", { selector: ".migration-value" }).length).toBeGreaterThan(0);
      expect(pagesLine()).toBe("12 / 12건 (100%)");

      if (mode === "실제 이관") {
        expect(screen.getByRole("link", { name: "개발 위키 열기" })).toHaveAttribute("href", "/spaces/sp1");
      } else {
        expect(screen.queryByText(/이관이 끝났습니다/)).not.toBeInTheDocument();
      }
      view.unmount();
      vi.useRealTimers();
    }
  });
});

describe("W29 마이그레이션 관리 — 접근", () => {
  it("없는 잡을 열면 그 사실을 알린다", async () => {
    renderApp("/admin/migrations/없는잡");

    expect(await screen.findByRole("heading", { name: "마이그레이션을 불러올 수 없습니다" })).toBeInTheDocument();
  });

  /**
   * 전역 관리자가 아니면 메뉴에 띄우지 않는다 — 눌러 봐야 "권한 없음"만 나온다.
   * 판정 근거는 `/api/org/me.globalRoles`다(U4) — 목업 기본값은 관리자라 여기서 비관리자를 심는다.
   */
  it("전역 관리자가 아니면 설정 메뉴에 마이그레이션 항목이 없다", async () => {
    seedOrgState({ self: { status: "ACTIVE", globalRoles: [] } });
    const user = userEvent.setup();
    renderApp("/spaces/sp1");
    await screen.findByRole("navigation", { name: "페이지 트리" });

    await user.click(screen.getByRole("button", { name: "설정" }));

    expect(await screen.findByRole("menuitem", { name: /단축키 도움말/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /마이그레이션/ })).not.toBeInTheDocument();
  });
});
