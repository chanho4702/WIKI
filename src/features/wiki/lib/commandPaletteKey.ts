/**
 * ⌘K / Ctrl+K — 명령 팔레트 여는 키(WIKI-4, ALM `isCommandPaletteKey`와 같은 규칙).
 *
 * 편집기(contenteditable) 안에서는 열지 않는다 — 편집기의 Mod-k는 링크 삽입이다. 한글 조합 중(IME)·
 * Alt/Shift 조합도 무시한다. 일반 입력칸(검색창·댓글)에서는 연다 — 그곳의 Ctrl+K는 브라우저 주소창 검색으로
 * 새어 나갈 뿐 앱 동작이 아니다.
 */
export function isCommandPaletteKey(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey) return false;
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return false;
  const target = event.target;
  return !(target instanceof Element && target.closest("[contenteditable]:not([contenteditable='false'])"));
}

/** 표기 — 맥은 ⌘, 그 밖은 Ctrl */
export function commandPaletteShortcutLabel(): string[] {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "");
  return [mac ? "⌘" : "Ctrl", "K"];
}
