import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import { Select, Tooltip, type SelectOption } from "@chanho/react";
import {
  Undo2,
  Redo2,
  Bold,
  Italic,
  Strikethrough,
  Code,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  SquareCode,
  Minus,
  Table,
  Link,
  Image,
  Pilcrow,
  Heading1,
  Heading2,
  Heading3,
} from "lucide-react";
import { promptImageUrl } from "../extensions/slashMenu";
import { openLinkEditor } from "../lib/linkCommand";
import { useControlledOpenState } from "../../lib/controlledOpenState";
import { InsertMenu } from "./InsertMenu";
import { EmojiPicker } from "./EmojiPicker";
import { TextColorControl } from "./ColorPalette";

/** 슬래시 메뉴 "이미지 (URL)"과 같은 입력 팝오버 — URL 입력/삽입 로직을 이중 정의하지 않는다 */
const insertImage = promptImageUrl;

/** 블록 타입 — 값은 아이콘+텍스트(목록·트리거 양쪽에 같은 아이콘) */
const BLOCK_OPTIONS: SelectOption[] = [
  { value: "paragraph", label: "본문", icon: <Pilcrow size={16} /> },
  { value: "h1", label: "제목 1", icon: <Heading1 size={16} /> },
  { value: "h2", label: "제목 2", icon: <Heading2 size={16} /> },
  { value: "h3", label: "제목 3", icon: <Heading3 size={16} /> },
];

/**
 * DS Select(Radix)는 목록이 닫힐 때 다음 태스크(setTimeout 0)에서 포커스를 트리거로 돌려준다.
 * 블록 타입을 바꾼 뒤에는 바로 이어 쓸 수 있게 편집기로 돌아가야 하므로, 그 복귀가 끝난 다음
 * 태스크에서 편집기에 포커스를 준다(바깥 setTimeout이 Radix 것보다 먼저 예약되므로 안쪽이 뒤에 돈다).
 */
function afterSelectCloses(fn: () => void) {
  setTimeout(() => setTimeout(fn, 0), 0);
}

export interface TopToolbarProps {
  editor: Editor;
  /**
   * 이모지 피커(W6 T4) 열림 상태를 WikiEditor가 제어할 때 지정한다 — 슬래시 메뉴 "이모지" 항목이
   * 이 팝오버를 열어야 하는데, 슬래시 메뉴 확장은 TopToolbar보다 먼저(useEditor 안에서) 구성되므로
   * 상태를 WikiEditor로 끌어올려야 두 진입점(이 버튼, 슬래시 메뉴)이 같은 팝오버를 공유한다.
   * 미지정 시(예: 이 컴포넌트 단독 테스트) EmojiPicker가 자체 내부 상태로 대체한다.
   */
  emojiPickerOpen?: boolean;
  onEmojiPickerOpenChange?: (open: boolean) => void;
  /** 파일 선택 이미지 업로드. 없으면 이미지 URL 입력 팝오버로 폴백한다(단독 사용/테스트 호환). */
  onUploadImage?: () => void;
  /** 형식 제한 없는 파일 첨부(본문 파일 칩, N9) — 요소 삽입 메뉴의 "파일 첨부"가 쓴다. */
  onUploadFile?: () => void;
  /**
   * 본문을 고칠 수 없는 동안(예: 로컬 복구본을 고르기 전) 툴바 전체를 막는다. `setEditable(false)`는 직접
   * 입력만 막고 툴바가 부르는 TipTap 명령(표·구분선 삽입 등)은 막지 못한다. `inert`로 드롭다운·피커까지
   * 한 번에 막고, 아이콘 버튼은 `disabled`로도 막아 보조기술에 상태가 드러나게 한다.
   */
  disabled?: boolean;
}

/** 컨플식 상단 고정 툴바 — 마크다운 표현 가능 컨트롤만. 정렬은 저장 포맷 제약으로 제외(로드맵 3단계) */
export function TopToolbar({
  editor,
  emojiPickerOpen,
  onEmojiPickerOpenChange,
  onUploadImage,
  onUploadFile,
  disabled: toolbarDisabled = false,
}: TopToolbarProps) {
  // emojiPickerOpen/onEmojiPickerOpenChange 쌍 판정(W7 T2) — 둘 다 있으면 controlled, 둘 다 없으면
  // 내부 state, 한쪽만 있으면 dev 경고 + 내부 state 폴백. 이렇게 정규화한 [open, setOpen]을
  // EmojiPicker에 항상 "완전한 쌍"으로 넘기므로, EmojiPicker 자신은 반쪽 프롭을 볼 일이 없다 —
  // InsertMenu의 onOpenEmoji도 이 setOpen 하나로 통일한다(이전엔 `onEmojiPickerOpenChange?.(true)`로
  // 옵셔널 체이닝했는데, 그러면 onEmojiPickerOpenChange 없이 emojiPickerOpen만 온 반쪽 배선에서
  // 이모지 항목 클릭이 조용히 아무 일도 안 했다).
  const [emojiOpen, setEmojiOpen] = useControlledOpenState("TopToolbar", emojiPickerOpen, onEmojiPickerOpenChange);

  // 셀렉션/문서 변경 시 활성 상태 갱신 — transaction 구독
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    editor.on("transaction", force);
    return () => {
      editor.off("transaction", force);
    };
  }, [editor]);

  const blockValue = editor.isActive("heading", { level: 1 })
    ? "h1"
    : editor.isActive("heading", { level: 2 })
      ? "h2"
      : editor.isActive("heading", { level: 3 })
        ? "h3"
        : "paragraph";

  const setBlock = (value: string) => {
    const chain = editor.chain().focus();
    if (value === "paragraph") chain.setParagraph().run();
    else chain.setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run();
    afterSelectCloses(() => {
      if (!editor.isDestroyed) editor.commands.focus();
    });
  };

  // 스크롤해 툴바가 상단에 붙었을 때만 아래 그림자를 그린다(WIKI-1 B3) — 맨 위에서는 구분선만.
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const scroller = toolbarRef.current?.closest<HTMLElement>(".wiki-content");
    const target: HTMLElement | Window = scroller ?? window;
    const onScroll = () => setStuck((scroller ? scroller.scrollTop : window.scrollY) > 0);
    onScroll();
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, []);

  // 아이콘 버튼 — 접근 가능한 이름은 aria-label(한국어)로 고정하고, 렌더되는 lucide 아이콘은
  // aria-hidden으로 접근성 트리에서 뺀다(이름 계산에 아이콘 SVG가 섞이지 않게). 호버 툴팁은 DS Tooltip
  // (네이티브 title은 지연이 길고 다크 모드를 따르지 않는다). 단축키가 있으면 툴팁에 함께 적는다.
  const btn = (label: string, icon: ReactNode, onClick: () => void, active = false, disabled = false, shortcut?: string) => (
    <Tooltip key={label} content={shortcut ? `${label} (${shortcut})` : label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled || toolbarDisabled}
        className={active ? "is-active" : undefined}
        // 마우스다운에서 preventDefault — 클릭 시점에 에디터 선택 영역이 blur로 풀리지 않게 한다
        onMouseDown={(e) => {
          e.preventDefault();
          onClick();
        }}
      >
        {icon}
      </button>
    </Tooltip>
  );

  return (
    <div
      ref={toolbarRef}
      className={`top-toolbar${stuck ? " is-stuck" : ""}`}
      role="toolbar"
      aria-label="편집 도구"
      aria-disabled={toolbarDisabled || undefined}
      inert={toolbarDisabled || undefined}
    >
      {btn("실행 취소", <Undo2 size={16} aria-hidden />, () => editor.chain().focus().undo().run(), false, !editor.can().undo(), "Ctrl+Z")}
      {btn("다시 실행", <Redo2 size={16} aria-hidden />, () => editor.chain().focus().redo().run(), false, !editor.can().redo(), "Ctrl+Shift+Z")}
      <span className="top-toolbar-divider" />
      {/* 라벨은 스크린리더용 — 컨플 툴바처럼 화면에는 트리거만 보인다(CSS에서 감춤) */}
      <Select
        className="top-toolbar-block-select"
        size="compact"
        label="블록 타입"
        value={blockValue}
        options={BLOCK_OPTIONS}
        onValueChange={setBlock}
      />
      <span className="top-toolbar-divider" />
      {btn("굵게", <Bold size={16} aria-hidden />, () => editor.chain().focus().toggleBold().run(), editor.isActive("bold"), false, "Ctrl+B")}
      {btn("기울임", <Italic size={16} aria-hidden />, () => editor.chain().focus().toggleItalic().run(), editor.isActive("italic"), false, "Ctrl+I")}
      {btn("취소선", <Strikethrough size={16} aria-hidden />, () => editor.chain().focus().toggleStrike().run(), editor.isActive("strike"))}
      {btn("코드", <Code size={16} aria-hidden />, () => editor.chain().focus().toggleCode().run(), editor.isActive("code"))}
      {/* 글자 색상 — 최근 색 원클릭 + 팔레트 드롭다운(컨플식 스플릿) */}
      <TextColorControl editor={editor} />
      <span className="top-toolbar-divider" />
      {btn("글머리 목록", <List size={16} aria-hidden />, () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"))}
      {btn("번호 목록", <ListOrdered size={16} aria-hidden />, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive("orderedList"))}
      {btn("체크박스 목록", <ListChecks size={16} aria-hidden />, () => editor.chain().focus().toggleTaskList().run(), editor.isActive("taskList"))}
      <span className="top-toolbar-divider" />
      {btn("인용", <Quote size={16} aria-hidden />, () => editor.chain().focus().toggleBlockquote().run(), editor.isActive("blockquote"))}
      {btn("코드 블록", <SquareCode size={16} aria-hidden />, () => editor.chain().focus().toggleCodeBlock().run(), editor.isActive("codeBlock"))}
      {btn("구분선", <Minus size={16} aria-hidden />, () => editor.chain().focus().setHorizontalRule().run())}
      {btn("표", <Table size={16} aria-hidden />, () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
      <span className="top-toolbar-divider" />
      {btn("링크", <Link size={16} aria-hidden />, () => openLinkEditor(editor), editor.isActive("link"), false, "Ctrl+K")}
      {btn("이미지", <Image size={16} aria-hidden />, () => onUploadImage ? onUploadImage() : insertImage(editor))}
      <span className="top-toolbar-divider" />
      <EmojiPicker editor={editor} open={emojiOpen} onOpenChange={setEmojiOpen} />
      <InsertMenu
        editor={editor}
        onOpenEmoji={() => setEmojiOpen(true)}
        onUploadImage={onUploadImage}
        onUploadFile={onUploadFile}
      />
    </div>
  );
}
