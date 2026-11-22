import { useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";

/**
 * 항목 아이콘 — lucide 아이콘이 기본이지만, lucide에 없는 것(열 N개 레이아웃)은 같은 규격의
 * 자체 SVG를 쓴다. 그래서 LucideIcon으로 좁히지 않고 렌더에 실제로 쓰는 props만 요구한다.
 */
export type SuggestionIcon = ComponentType<{
  size?: number;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}>;

/** 캐럿 위치 — 팝업을 아래에 둘지 위로 뒤집을지 판단하려면 위/아래 경계가 둘 다 필요하다. */
export interface SuggestionAnchor {
  top: number;
  bottom: number;
  left: number;
}

export interface SuggestionRowItem {
  id: string;
  label: string;
  description?: string;
  icon?: SuggestionIcon;
  shortcut?: string;
}

export interface SuggestionPopupProps {
  items: SuggestionRowItem[];
  /** items[i] 위의 그룹 헤더 — 앞 행과 그룹이 달라지는 지점에 헤더를 그린다. 생략하면 평면 목록 */
  groups?: Array<string | undefined>;
  highlight: number;
  anchor: SuggestionAnchor;
  onPick: (index: number) => void;
  /** 마우스로 행을 가리키면 하이라이트를 옮긴다(키보드 하이라이트와 같은 상태) */
  onHover?: (index: number) => void;
  /** 결과 0건일 때 보일 안내 — 주면 빈 목록 대신 "결과 없음" 행을 그린다 */
  emptyText?: string;
  /** listbox의 접근성 이름 — [[ 자동완성/슬래시 메뉴 등 호출부마다 다르다 */
  ariaLabel: string;
}

/** 캐럿과 팝업 사이 간격 — 컨플루언스 type-ahead offset [0, 8](05 §1.2). */
const GAP = 8;
/** 뷰포트 가장자리에 붙지 않게 남기는 여백. */
const MARGIN = 8;

/** 같은 그룹이 이어지는 행을 묶는다 — 헤더 없는 평면 목록이면 이름 없는 묶음 하나다. */
export function groupRows<T>(items: T[], groups?: Array<string | undefined>) {
  const sections: Array<{ name?: string; rows: Array<{ item: T; index: number }> }> = [];
  items.forEach((item, index) => {
    const name = groups?.[index];
    const last = sections[sections.length - 1];
    if (last && last.name === name) last.rows.push({ item, index });
    else sections.push({ name, rows: [{ item, index }] });
  });
  return sections;
}

export interface SuggestionRowProps {
  item: SuggestionRowItem;
  index: number;
  selected: boolean;
  /** 같은 화면에 메뉴가 둘 떠도 설명 id가 겹치지 않게 하는 접두사 */
  idPrefix: string;
  onPick: (index: number) => void;
  onHover?: (index: number) => void;
}

/**
 * 메뉴 한 행 — [아이콘 타일] [라벨 / 설명 2줄] [단축키]. 슬래시 메뉴·요소 브라우저 공용.
 * 아이콘·설명이 없는 행([[ 자동완성·@멘션)은 한 줄 행으로 그려진다.
 *
 * li[role=option]과 안쪽 button 양쪽에 aria-label을 걸어 접근 가능한 이름을 라벨만으로 고정한다
 * (그렇지 않으면 설명 텍스트까지 섞여 getByRole name 매치가 깨진다). 설명은 aria-describedby로 잇는다.
 */
export function SuggestionRow({ item, index, selected, idPrefix, onPick, onHover }: SuggestionRowProps) {
  const descriptionId = item.description ? `${idPrefix}-desc-${index}` : undefined;
  const Icon = item.icon;
  return (
    <li
      role="option"
      aria-label={item.label}
      aria-selected={selected}
      data-index={index}
      className={`editor-suggestion-row${selected ? " is-highlighted" : ""}`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={item.label}
        aria-describedby={descriptionId}
        // mousedown에서 선택 — 편집기 선택이 blur로 풀리기 전에 처리한다
        onMouseDown={(e) => {
          e.preventDefault();
          onPick(index);
        }}
        // mouseenter가 아니라 mousemove — 키보드로 목록이 스크롤돼 포인터 밑으로 행이 지나갈 때
        // 하이라이트를 빼앗지 않는다(실제로 마우스를 움직였을 때만 따라온다)
        onMouseMove={onHover && !selected ? () => onHover(index) : undefined}
      >
        {Icon && (
          <span className="editor-suggestion-tile" aria-hidden="true">
            <Icon size={16} aria-hidden className="editor-suggestion-icon" />
          </span>
        )}
        <span className="editor-suggestion-text">
          <span className="editor-suggestion-label">{item.label}</span>
          {item.description && (
            <span id={descriptionId} className="editor-suggestion-description">
              {item.description}
            </span>
          )}
        </span>
        {item.shortcut && (
          <kbd className="editor-suggestion-shortcut" aria-hidden="true">
            {item.shortcut}
          </kbd>
        )}
      </button>
    </li>
  );
}

/** 그룹 헤더 + 행 묶음을 그린다 — 헤더는 role=group의 이름이 된다(키보드 순회 대상이 아니다). */
export function SuggestionRows({
  items,
  groups,
  highlight,
  idPrefix,
  onPick,
  onHover,
}: {
  items: SuggestionRowItem[];
  groups?: Array<string | undefined>;
  highlight: number;
  idPrefix: string;
  onPick: (index: number) => void;
  onHover?: (index: number) => void;
}): ReactNode {
  return groupRows(items, groups).map((section, s) => {
    const rows = section.rows.map(({ item, index }) => (
      <SuggestionRow
        key={`${index}-${item.id}`}
        item={item}
        index={index}
        selected={index === highlight}
        idPrefix={idPrefix}
        onPick={onPick}
        onHover={onHover}
      />
    ));
    if (!section.name) return rows;
    const headerId = `${idPrefix}-group-${s}`;
    return (
      <li key={`group-${s}`} role="presentation" className="editor-suggestion-section">
        <div id={headerId} className="editor-suggestion-group" aria-hidden="true">
          {section.name}
        </div>
        <ul role="group" aria-labelledby={headerId} className="editor-suggestion-group-rows">
          {rows}
        </ul>
      </li>
    );
  });
}

let popupSeq = 0;

/** 에디터 위 절대 위치 후보 목록 — [[자동완성·@멘션·슬래시 메뉴 공용. 옵션은 탭 순서 제외(role=option) */
export function SuggestionPopup({
  items,
  groups,
  highlight,
  anchor,
  onPick,
  onHover,
  emptyText,
  ariaLabel,
}: SuggestionPopupProps) {
  const ref = useRef<HTMLUListElement>(null);
  const [idPrefix] = useState(() => `suggestion-${++popupSeq}`);
  // 첫 렌더는 캐럿 아래(기존 동작). 측정 후 필요하면 페인트 전에 뒤집는다.
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + GAP, placement: "bottom" });

  /**
   * 뷰포트 충돌 보정. 이게 없으면 문서 하단에서 `/`를 쳤을 때 목록이 화면 아래로 넘어가
   * 가려진다 — position:fixed라 스크롤로도 따라잡을 수 없어서 항목을 아예 고를 수 없었다.
   *
   * 아래에 자리가 없으면 캐럿 위로 뒤집고, 위도 모자라면(짧은 창) 뷰포트 안으로 밀어넣는다.
   * 가로도 같은 이유로 오른쪽 경계에서 잘리지 않게 clamp한다. 뒤집혔는지는 data-placement로
   * 내보내 등장 모션 방향(위에서/아래에서)을 맞춘다.
   *
   * useLayoutEffect인 이유: 페인트 전에 위치를 확정해야 한 프레임 깜빡이지 않는다.
   */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const vw = window.innerWidth;

    let top = anchor.bottom + GAP;
    let placement = "bottom";
    if (top + height > vh - MARGIN) {
      const above = anchor.top - GAP - height;
      if (above >= MARGIN) {
        top = above;
        placement = "top";
      } else {
        top = Math.max(MARGIN, vh - MARGIN - height);
      }
    }
    const left = Math.max(MARGIN, Math.min(anchor.left, vw - MARGIN - width));

    setPos((prev) =>
      prev.top === top && prev.left === left && prev.placement === placement ? prev : { top, left, placement },
    );
  }, [anchor.top, anchor.bottom, anchor.left, items.length]);

  // 키보드 순회가 스크롤을 따라가게 — 목록이 max-height로 잘려 있을 때 화살표로 내려가면
  // 하이라이트가 접힌 영역으로 사라졌다("항목이 없어 보임"). nearest: 이미 보이면 안 움직인다.
  // 그룹 헤더가 섞여 자식 순서 ≠ 행 순서라 data-index로 찾는다. 첫 행이면 그 그룹 헤더까지 보이게 한다.
  useLayoutEffect(() => {
    const row = ref.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`);
    if (!row) return;
    const section = row.closest<HTMLElement>(".editor-suggestion-section");
    const target = section && section.querySelector("[data-index]") === row ? section : row;
    target.scrollIntoView?.({ block: "nearest" });
  }, [highlight]);

  return (
    <ul
      ref={ref}
      className="editor-suggestions"
      role="listbox"
      aria-label={ariaLabel}
      data-placement={pos.placement}
      style={{ left: pos.left, top: pos.top }}
    >
      {items.length === 0 && emptyText ? (
        <li className="editor-suggestion-empty" role="presentation">
          <span className="editor-suggestion-empty-title">{emptyText}</span>
          <span className="editor-suggestion-empty-hint">
            <kbd>Esc</kbd> 닫기
          </span>
        </li>
      ) : (
        <SuggestionRows
          items={items}
          groups={groups}
          highlight={highlight}
          idPrefix={idPrefix}
          onPick={onPick}
          onHover={onHover}
        />
      )}
    </ul>
  );
}
