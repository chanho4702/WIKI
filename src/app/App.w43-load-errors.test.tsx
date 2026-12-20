import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./testUtils";
import * as store from "../features/wiki/store/wikiStore";
import type { ListSlice, Page } from "../features/wiki/store/types";

/*
 * WIKI-4 B — 로드 실패를 끝없는 스켈레톤이나 빈 목록으로 위장하지 않는다.
 * 각 화면은 "무엇을 못 읽었는지 + 서버 사유 + 다시 시도"를 보이고, 다시 시도하면 회복한다.
 * 이름 풀이(listUsers)처럼 부가 정보의 실패는 화면을 막지 않고 `사용자 #id` 폴백으로 접는다.
 */

beforeEach(() => {
  localStorage.clear();
  store.__resetForTest();
});
afterEach(() => vi.restoreAllMocks());

describe("라벨 화면", () => {
  it("라벨 목록을 못 읽으면 사유와 다시 시도를 보이고, 다시 시도하면 회복한다", async () => {
    const user = userEvent.setup();
    await store.setLabels("pg1", ["design"]);
    const real = store.listSpaceLabels;
    vi.spyOn(store, "listSpaceLabels")
      .mockRejectedValueOnce(new Error("서비스를 사용할 수 없습니다"))
      .mockImplementation(real);

    renderApp("/spaces/sp1/labels");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("라벨을 불러오지 못했습니다: 서비스를 사용할 수 없습니다");
    expect(screen.queryByText("아직 라벨이 없습니다")).not.toBeInTheDocument();

    await user.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("link", { name: /design/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("라벨 문서 목록이 403이면 빈 결과가 아니라 권한 사유를 보인다", async () => {
    await store.setLabels("pg1", ["design"]);
    // 화면은 쪽 함수로 읽는다(WIKI-4)
    vi.spyOn(store, "listPagesWithLabelSlice").mockRejectedValue(new Error("권한이 없습니다."));

    renderApp("/spaces/sp1/labels/design");

    const section = await screen.findByRole("region", { name: "design 라벨이 붙은 문서" });
    expect(await within(section).findByRole("alert")).toHaveTextContent("문서를 불러오지 못했습니다: 권한이 없습니다.");
    expect(within(section).queryByText("이 라벨이 붙은 문서가 없습니다")).not.toBeInTheDocument();
  });

  it("라벨을 바꿔 누른 뒤 늦게 온 이전 라벨의 결과가 새 목록을 덮지 않는다", async () => {
    const user = userEvent.setup();
    await store.setLabels("pg1", ["design"]);
    await store.setLabels("pg2", ["api"]);
    let releaseDesign: (pages: ListSlice<Page>) => void = () => {};
    const real = store.listPagesWithLabelSlice;
    const pg1 = (await store.getPage("pg1"))!;
    vi.spyOn(store, "listPagesWithLabelSlice").mockImplementation((spaceId, name, query) =>
      name === "design"
        ? new Promise<ListSlice<Page>>((resolve) => {
            releaseDesign = resolve;
          })
        : real(spaceId, name, query),
    );

    renderApp("/spaces/sp1/labels/design");
    await user.click(await screen.findByRole("link", { name: /api/ }));
    const section = await screen.findByRole("region", { name: "api 라벨이 붙은 문서" });
    const pg2 = (await store.getPage("pg2"))!;
    expect(await within(section).findByRole("link", { name: pg2.title })).toBeInTheDocument();

    await act(async () => {
      releaseDesign({ items: [pg1], nextCursor: null, truncated: false });
    });
    expect(within(section).queryByRole("link", { name: pg1.title })).not.toBeInTheDocument();
    expect(within(section).getByRole("link", { name: pg2.title })).toBeInTheDocument();
  });
});

describe("스페이스 개요", () => {
  it("최상위 목록을 못 읽으면 '첫 페이지 만들기'로 둔갑하지 않고 에러를 보인다", async () => {
    const user = userEvent.setup();
    const real = store.listChildren;
    vi.spyOn(store, "listChildren")
      .mockRejectedValueOnce(new Error("권한 서비스에 연결할 수 없습니다"))
      .mockImplementation(real);

    renderApp("/spaces/sp1");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("스페이스 콘텐츠를 불러오지 못했습니다: 권한 서비스에 연결할 수 없습니다");
    expect(screen.queryByText("아직 페이지가 없습니다")).not.toBeInTheDocument();
    // 헤더(이름·구독)는 실패해도 남는다
    expect(screen.getByRole("heading", { level: 1, name: "개발 위키" })).toBeInTheDocument();

    await user.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("region", { name: "스페이스 콘텐츠" })).toBeInTheDocument();
  });

  it("최근 업데이트만 실패하면 그 섹션에만 에러를 보인다", async () => {
    vi.spyOn(store, "listRecentlyUpdated").mockRejectedValue(new Error("서비스를 사용할 수 없습니다"));

    renderApp("/spaces/sp1");

    const recent = await screen.findByRole("region", { name: "최근 업데이트" });
    expect(await within(recent).findByRole("alert")).toHaveTextContent(
      "최근 업데이트를 불러오지 못했습니다: 서비스를 사용할 수 없습니다",
    );
    expect(screen.getByRole("region", { name: "스페이스 콘텐츠" })).toBeInTheDocument();
  });
});

describe("편집 화면", () => {
  it("페이지를 못 읽으면(403) 끝없는 스켈레톤 대신 사유와 다시 시도를 보인다", async () => {
    const user = userEvent.setup();
    const real = store.getPage;
    vi.spyOn(store, "getPage")
      .mockRejectedValueOnce(new Error("이 페이지를 볼 권한이 없습니다"))
      .mockImplementation(real);

    renderApp("/spaces/sp1/pages/pg1/edit");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("페이지를 불러오지 못했습니다: 이 페이지를 볼 권한이 없습니다");
    expect(screen.queryByLabelText("페이지 로딩 중")).not.toBeInTheDocument();

    await user.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByDisplayValue("시작하기")).toBeInTheDocument();
  });

  it("사용자 디렉터리가 실패해도 편집 화면은 열린다", async () => {
    vi.spyOn(store, "listUsers").mockRejectedValue(new Error("조직 서비스를 사용할 수 없습니다"));
    renderApp("/spaces/sp1/pages/pg1/edit");
    expect(await screen.findByDisplayValue("시작하기")).toBeInTheDocument();
  });
});

describe("이름 풀이 실패는 화면을 막지 않는다(listUsers)", () => {
  it("휴지통 — 삭제자는 `사용자 #id`로 보인다", async () => {
    await store.deletePage("pg2");
    vi.spyOn(store, "listUsers").mockRejectedValue(new Error("조직 서비스를 사용할 수 없습니다"));
    renderApp("/spaces/sp1/trash");
    const row = await screen.findByRole("row", { name: /팀 규칙/ });
    expect(within(row).getByText(/^사용자 #/)).toBeInTheDocument();
  });

  it("보관함 — 보관한 사람은 `사용자 #id`로 보인다", async () => {
    await store.archivePage("pg2");
    vi.spyOn(store, "listUsers").mockRejectedValue(new Error("조직 서비스를 사용할 수 없습니다"));
    renderApp("/spaces/sp1/archive");
    const row = await screen.findByRole("row", { name: /팀 규칙/ });
    expect(within(row).getByText(/^사용자 #/)).toBeInTheDocument();
  });

  it("스페이스 설정 — 권한 탭이 열린다", async () => {
    vi.spyOn(store, "listUsers").mockRejectedValue(new Error("조직 서비스를 사용할 수 없습니다"));
    renderApp("/spaces/sp1/settings/permissions");
    expect(await screen.findByRole("heading", { name: "권한" })).toBeInTheDocument();
  });

  it("스페이스 삭제 기록 — 기록은 그대로 보인다", async () => {
    const victim = await store.createSpace({ key: "TMP", name: "임시" });
    await store.deleteSpace(victim.id);
    vi.spyOn(store, "listUsers").mockRejectedValue(new Error("조직 서비스를 사용할 수 없습니다"));
    renderApp("/admin/audit");
    expect(await screen.findByText(`${victim.name} (${victim.key})`)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
