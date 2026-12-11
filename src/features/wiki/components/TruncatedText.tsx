import type { MouseEvent } from "react";

/**
 * 실제로 넘칠 때만 `title`을 채운다.
 *
 * 항상 title을 달면 짧은 이름에도 툴팁이 떠서 소음이 된다 — 컨플루언스 트리도 넘치는 항목만
 * title을 갖는다. 넘침 판정은 hover 시점에 한다: 폭은 사이드바 리사이즈·창 크기로 계속 변하고,
 * 렌더 시점에 재면 그때마다 레이아웃을 강제로 계산해야 한다.
 *
 * 전체 텍스트는 DOM에 그대로 남으므로(잘리는 건 시각 표현뿐) 스크린리더는 원래 이름을 읽는다.
 * 그래서 DS `Tooltip`(포커스 가능한 트리거 전용)을 쓰지 않고 네이티브 title로 충분하다.
 */
export type OverflowAxis = "inline" | "block";

/**
 * `axis`: 한 줄 말줄임(`inline`, 기본)은 가로 넘침으로, 여러 줄 클램프(`block`, `-webkit-line-clamp`)는
 * 세로 넘침으로 판정한다 — 클램프된 요소는 줄바꿈되므로 가로로는 넘치지 않는다.
 */
export function applyOverflowTitle(el: HTMLElement, text: string, axis: OverflowAxis = "inline"): void {
  setOverflowTitle(el, text, isOverflowing(el, axis));
}

function isOverflowing(el: HTMLElement, axis: OverflowAxis): boolean {
  return axis === "block" ? el.scrollHeight > el.clientHeight : el.scrollWidth > el.clientWidth;
}

function setOverflowTitle(el: HTMLElement, text: string, overflowing: boolean): void {
  if (overflowing) {
    if (el.title !== text) el.title = text;
  } else if (el.hasAttribute("title")) {
    el.removeAttribute("title");
  }
}

/**
 * 이미 말줄임 CSS를 가진 요소(버튼·링크 등 감쌀 수 없는 자리)에 그대로 펼쳐 넣는 props.
 * 훅이 아니므로 `.map()` 안에서도 쓸 수 있다.
 */
export function overflowTitleProps(text: string, axis: OverflowAxis = "inline"): {
  onMouseEnter: (event: MouseEvent<HTMLElement>) => void;
} {
  return {
    onMouseEnter: (event: MouseEvent<HTMLElement>) => applyOverflowTitle(event.currentTarget, text, axis),
  };
}

/**
 * 글자를 실제로 자르는 것이 호스트(버튼)가 아니라 그 안의 줄(span)일 때 — 호스트의 scrollWidth는 자식이
 * 스스로 잘라 낸 글자를 반영하지 않는다. `selector`로 고른 자식 중 하나라도 넘치면 호스트에 title을 단다.
 */
export function overflowTitleFromChildrenProps(text: string, selector: string): {
  onMouseEnter: (event: MouseEvent<HTMLElement>) => void;
} {
  return {
    onMouseEnter: (event: MouseEvent<HTMLElement>) => {
      const host = event.currentTarget;
      const clipped = Array.from(host.querySelectorAll<HTMLElement>(selector)).some((el) => isOverflowing(el, "inline"));
      setOverflowTitle(host, text, clipped);
    },
  };
}

export interface TruncatedTextProps {
  /** 화면에 그리는 값이자, 넘칠 때 툴팁으로 보여 줄 전체 값 */
  text: string;
  /** 자리별 클래스(레이아웃·색). `.wiki-truncate`(말줄임)와 함께 붙는다. */
  className?: string;
}

/** 한 줄 말줄임 + (넘칠 때만) 전체 이름 툴팁. 이름을 보여 주는 모든 자리가 이 컴포넌트를 쓴다. */
export function TruncatedText({ text, className }: TruncatedTextProps) {
  return (
    <span
      className={className ? `wiki-truncate ${className}` : "wiki-truncate"}
      onMouseEnter={(event) => applyOverflowTitle(event.currentTarget, text)}
    >
      {text}
    </span>
  );
}
