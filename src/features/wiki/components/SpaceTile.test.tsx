import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { SPACE_TILE_TONES, SpaceTile, spaceInitials, spaceTileTone } from "./SpaceTile";

describe("SpaceTile", () => {
  it("이니셜 — 라틴 두 단어는 머리글자 둘, 그 밖에는 첫 글자 하나", () => {
    expect(spaceInitials("Agent Platform")).toBe("AP");
    expect(spaceInitials("개발 위키")).toBe("개");
    expect(spaceInitials("qwe")).toBe("Q");
    expect(spaceInitials("메일 E2E 713455")).toBe("메");
    expect(spaceInitials("  ")).toBe("?");
  });

  it("색은 id에서 결정론적으로 6종 틴트 중 하나를 고른다", () => {
    const tone = spaceTileTone("sp1");
    expect(SPACE_TILE_TONES).toContain(tone);
    expect(spaceTileTone("sp1")).toBe(tone);
    const tones = new Set(Array.from({ length: 60 }, (_, i) => spaceTileTone(`space-${i}`)));
    expect(tones.size).toBe(SPACE_TILE_TONES.length);
  });

  it("장식이라 접근성 트리에서 빠지고, 아이콘을 주면 이니셜 대신 그린다", () => {
    const { container, rerender } = render(<SpaceTile id="sp1" name="개발 위키" size="medium" />);
    const tile = container.querySelector(".space-tile")!;
    expect(tile).toHaveAttribute("aria-hidden", "true");
    expect(tile).toHaveClass("space-tile--medium", `space-tile--${spaceTileTone("sp1")}`);
    expect(tile).toHaveTextContent("개");
    rerender(<SpaceTile id="sp1" name="개발 위키" icon={<svg data-testid="i" />} />);
    expect(container.querySelector(".space-tile svg")).not.toBeNull();
    expect(container.querySelector(".space-tile")).not.toHaveTextContent("개");
  });
});
