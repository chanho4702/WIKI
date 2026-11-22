import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SuggestionPopup } from "./SuggestionPopup";

/**
 * 위치 보정 검증. 실제로 났던 문제는 "문서 하단에서 `/`를 치면 메뉴가 화면 아래로 숨는다"였다 —
 * position:fixed라 스크롤로도 못 따라가서 항목을 아예 고를 수 없었다.
 *
 * jsdom은 레이아웃을 하지 않아 getBoundingClientRect가 전부 0을 준다. 뒤집기 판단이 팝업 크기에
 * 달려 있으므로 크기를 직접 심어준다.
 */
function stubPopupSize(width: number, height: number) {
  const spy = vi
    .spyOn(HTMLUListElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
  return spy;
}

const ITEMS = [
  { id: "h1", label: "제목 1" },
  { id: "h2", label: "제목 2" },
];

function renderAt(anchor: { top: number; bottom: number; left: number }) {
  render(
    <SuggestionPopup ariaLabel="블록 삽입 메뉴" items={ITEMS} highlight={0} anchor={anchor} onPick={() => {}} />,
  );
  return screen.getByRole("listbox", { name: "블록 삽입 메뉴" });
}

describe("SuggestionPopup 위치 보정", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("아래에 자리가 있으면 캐럿 아래에 그린다", () => {
    stubPopupSize(220, 200);
    // 뷰포트 768 기준 한참 위 — 200px 목록이 그대로 들어간다
    const list = renderAt({ top: 100, bottom: 120, left: 40 });

    expect(list).toHaveStyle({ top: "128px" }); // bottom + GAP(8, 05 §1.2)
    expect(list).toHaveStyle({ left: "40px" });
  });

  it("아래 공간이 모자라면 캐럿 위로 뒤집는다", () => {
    stubPopupSize(220, 200);
    // 캐럿이 문서 하단(bottom 740) — 740+8+200=948 > 768이라 아래로는 못 그린다
    const list = renderAt({ top: 720, bottom: 740, left: 40 });

    // top(720) - GAP(8) - height(200) = 512
    expect(list).toHaveStyle({ top: "512px" });
    expect(list).toHaveAttribute("data-placement", "top");
  });

  it("위아래 어디에도 안 들어가면 뷰포트 안으로 밀어넣는다", () => {
    // 창이 짧아 목록(700)이 위로 뒤집어도 안 들어간다 — 화면 밖으로 내보내지 않는다
    stubPopupSize(220, 700);
    const list = renderAt({ top: 300, bottom: 320, left: 40 });

    // max(MARGIN 8, vh 768 - MARGIN 8 - height 700) = 60
    expect(list).toHaveStyle({ top: "60px" });
  });

  it("오른쪽 경계에서 가로로 잘리지 않게 clamp한다", () => {
    stubPopupSize(220, 100);
    // 뷰포트 1024, 캐럿이 오른쪽 끝(1000) — 그대로 두면 목록이 오른쪽으로 넘친다
    const list = renderAt({ top: 100, bottom: 120, left: 1000 });

    // min(1000, 1024 - MARGIN 8 - width 220) = 796
    expect(list).toHaveStyle({ left: "796px" });
  });
});


describe("SuggestionPopup — 키보드 순회 스크롤", () => {
  it("하이라이트가 바뀌면 해당 항목을 scrollIntoView한다(max-height로 잘린 목록 대비)", () => {
    const calls: unknown[] = [];
    // 주의: 테스트 스코프의 Element와 jsdom 문서 realm의 Element가 달라 전역 Element 패치는
    // 헛돈다 — 실제 DOM 요소가 상속하는 window.HTMLElement 쪽을 패치해야 한다.
    const proto = window.HTMLElement.prototype as unknown as {
      scrollIntoView?: (arg?: unknown) => void;
    };
    const original = proto.scrollIntoView;
    proto.scrollIntoView = function (arg?: unknown) {
      calls.push(arg);
    };
    try {
      const items = Array.from({ length: 20 }, (_, i) => ({ id: `i${i}`, label: `항목 ${i}` }));
      const { rerender } = render(
        <SuggestionPopup
          ariaLabel="테스트"
          items={items}
          highlight={0}
          anchor={{ top: 10, bottom: 30, left: 10 }}
          onPick={() => {}}
        />,
      );
      const before = calls.length;
      rerender(
        <SuggestionPopup
          ariaLabel="테스트"
          items={items}
          highlight={15}
          anchor={{ top: 10, bottom: 30, left: 10 }}
          onPick={() => {}}
        />,
      );
      expect(calls.length).toBeGreaterThan(before);
      expect(calls[calls.length - 1]).toEqual({ block: "nearest" });
    } finally {
      proto.scrollIntoView = original;
    }
  });
});

describe("SuggestionPopup — 그룹·결과 없음·마우스 하이라이트(WIKI-1 B1)", () => {
  const anchor = { top: 10, bottom: 30, left: 10 };

  it("그룹 헤더는 role=group의 이름이 되고, 행은 그 안의 option이다", () => {
    render(
      <SuggestionPopup
        ariaLabel="블록 삽입 메뉴"
        items={[
          { id: "table", label: "표" },
          { id: "h1", label: "제목 1" },
          { id: "bullet", label: "글머리 목록" },
        ]}
        groups={["최근 사용", "기본 서식", "목록"]}
        highlight={0}
        anchor={anchor}
        onPick={() => {}}
      />,
    );
    const recent = screen.getByRole("group", { name: "최근 사용" });
    expect(within(recent).getByRole("option", { name: "표" })).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("group", { name: "목록" })).getByRole("option", { name: "글머리 목록" })).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("결과 0건이고 emptyText가 있으면 '결과 없음' 안내를 그린다(선택 가능한 행은 없다)", () => {
    render(<SuggestionPopup ariaLabel="블록 삽입 메뉴" items={[]} highlight={0} anchor={anchor} onPick={() => {}} emptyText="결과 없음" />);
    expect(screen.getByText("결과 없음")).toBeInTheDocument();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("마우스를 움직여 가리킨 행으로 하이라이트를 옮긴다(onHover)", () => {
    const onHover = vi.fn();
    render(
      <SuggestionPopup
        ariaLabel="블록 삽입 메뉴"
        items={ITEMS}
        highlight={0}
        anchor={anchor}
        onPick={() => {}}
        onHover={onHover}
      />,
    );
    fireEvent.mouseMove(screen.getByRole("button", { name: "제목 2" }));
    expect(onHover).toHaveBeenCalledWith(1);
  });
});
