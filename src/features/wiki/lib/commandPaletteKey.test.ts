import { describe, expect, it } from "vitest";
import { isCommandPaletteKey } from "./commandPaletteKey";

function press(init: KeyboardEventInit, target?: Element): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "k", bubbles: true, ...init });
  if (target) Object.defineProperty(event, "target", { value: target });
  return event;
}

describe("isCommandPaletteKey", () => {
  it("Ctrl+K·⌘K만 연다", () => {
    expect(isCommandPaletteKey(press({ ctrlKey: true }))).toBe(true);
    expect(isCommandPaletteKey(press({ metaKey: true, key: "K" }))).toBe(true);
    expect(isCommandPaletteKey(press({}))).toBe(false);
    expect(isCommandPaletteKey(press({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isCommandPaletteKey(press({ ctrlKey: true, isComposing: true }))).toBe(false);
  });

  it("편집기(contenteditable) 안에서는 열지 않는다 — 편집기의 Mod-k는 링크", () => {
    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    const inner = document.createElement("p");
    editor.append(inner);
    expect(isCommandPaletteKey(press({ ctrlKey: true }, inner))).toBe(false);
    const input = document.createElement("input");
    expect(isCommandPaletteKey(press({ ctrlKey: true }, input))).toBe(true);
  });
});
