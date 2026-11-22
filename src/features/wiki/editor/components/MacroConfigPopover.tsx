import { useContext, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button, Popover, TextArea, TextField } from "@chanho/react";
import type { LabelCount, PageNode } from "../../store/types";
import { listSpaceLabels, searchPageTitles } from "../../store/wikiStore";
import { RECENTLY_UPDATED_DEFAULT, RECENTLY_UPDATED_MAX } from "../../lib/remarkContentMacros";
import { foldMathLatex, mathLatexError, type MacroAttrs } from "../extensions/macroBlock";
// MacroBlockView와 서로 import한다 — 둘 다 렌더 시점에만 참조하므로 모듈 평가 순서와 무관하다
import { MacroEditorContext, MathPreview } from "./MacroBlockView";

/**
 * 매크로 설정 팝오버(WIKI-1 A3) — 컨플루언스 config panel의 경량판.
 *
 * 저장 버튼이 없다: 필드를 바꾸면 그 자리에서 노드 속성에 반영된다(텍스트 입력은 150ms 디바운스 —
 * 미리보기가 키 입력마다 다시 조회하지 않게). "완료"·ESC로 닫으면 포커스가 블록으로 돌아간다.
 */

export type MacroCloseReason = "escape" | "done" | "outside";

const DEBOUNCE_MS = 150;

interface Props {
  open: boolean;
  attrs: MacroAttrs;
  label: string;
  spaceId: string | null;
  onChange: (patch: Partial<Omit<MacroAttrs, "kind">>) => void;
  onClose: (reason: MacroCloseReason) => void;
  onOpen: () => void;
}

/** 입력값을 150ms 뒤에 반영한다. 닫힐 때 남은 값은 flush로 즉시 반영한다. */
function useDebouncedCommit(value: string, commit: (value: string) => void) {
  const latest = useRef({ value, commit, pending: false });
  latest.current.commit = commit;
  useEffect(() => {
    latest.current.value = value;
    latest.current.pending = true;
    const timer = window.setTimeout(() => {
      latest.current.pending = false;
      latest.current.commit(value);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [value]);
  return () => {
    if (!latest.current.pending) return;
    latest.current.pending = false;
    latest.current.commit(latest.current.value);
  };
}

/** 라벨 입력 — 스페이스 라벨 목록에서 자동완성(목록을 못 받아도 자유 입력은 된다). */
function LabelField({
  initial,
  spaceId,
  onCommit,
  registerFlush,
  inputRef,
}: {
  initial: string;
  spaceId: string | null;
  onCommit: (value: string) => void;
  registerFlush: (flush: () => void) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [value, setValue] = useState(initial);
  const [labels, setLabels] = useState<LabelCount[]>([]);
  const flush = useDebouncedCommit(value, (v) => onCommit(v.trim()));
  registerFlush(flush);

  useEffect(() => {
    if (!spaceId) return;
    let cancelled = false;
    listSpaceLabels(spaceId)
      .then((found) => {
        if (!cancelled) setLabels(found);
      })
      .catch(() => {
        // 자동완성을 못 받아도 라벨은 직접 입력할 수 있다
      });
    return () => {
      cancelled = true;
    };
  }, [spaceId]);

  const q = value.trim().toLowerCase();
  const matches = labels.filter((l) => l.name.toLowerCase().includes(q) && l.name !== value.trim()).slice(0, 6);
  return (
    <div className="macro-config-field">
      <TextField
        ref={inputRef}
        label="라벨"
        size="compact"
        placeholder="예: 프로젝트"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      {matches.length > 0 ? (
        <ul className="macro-config-suggestions" aria-label="라벨 제안">
          {matches.map((l) => (
            <li key={l.name}>
              <button
                type="button"
                className="macro-config-suggestion"
                onClick={() => {
                  setValue(l.name);
                  onCommit(l.name);
                }}
              >
                <span>{l.name}</span>
                <span className="macro-config-suggestion-meta">{l.count}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** 문서 제목 입력 — 스페이스 제목 검색 자동완성(편집기의 [[ 자동완성과 같은 스토어 함수). */
function PageTitleField({
  initial,
  spaceId,
  onCommit,
  registerFlush,
  inputRef,
}: {
  initial: string;
  spaceId: string | null;
  onCommit: (value: string) => void;
  registerFlush: (flush: () => void) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [value, setValue] = useState(initial);
  const [results, setResults] = useState<PageNode[]>([]);
  const flush = useDebouncedCommit(value, (v) => onCommit(v.trim()));
  registerFlush(flush);

  useEffect(() => {
    const q = value.trim();
    if (!spaceId || !q) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchPageTitles(spaceId, q)
        .then((found) => {
          if (!cancelled) setResults(found.filter((p) => p.title !== q).slice(0, 6));
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [spaceId, value]);

  return (
    <div className="macro-config-field">
      <TextField
        ref={inputRef}
        label="문서 제목"
        size="compact"
        placeholder="제목으로 찾기"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      {results.length > 0 ? (
        <ul className="macro-config-suggestions" aria-label="문서 제안">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="macro-config-suggestion"
                onClick={() => {
                  setValue(p.title);
                  onCommit(p.title);
                }}
              >
                <span>{p.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function LimitField({
  initial,
  onCommit,
  inputRef,
}: {
  initial: number | null;
  onCommit: (value: number) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [value, setValue] = useState(String(initial ?? RECENTLY_UPDATED_DEFAULT));
  const parsed = Number.parseInt(value, 10);
  const invalid = !Number.isFinite(parsed) || parsed < 1 || parsed > RECENTLY_UPDATED_MAX;
  return (
    <TextField
      ref={inputRef}
      label="표시할 문서 수"
      size="compact"
      type="number"
      min={1}
      max={RECENTLY_UPDATED_MAX}
      value={value}
      error={invalid ? `1~${RECENTLY_UPDATED_MAX} 사이의 숫자를 입력하세요` : undefined}
      onChange={(e) => {
        setValue(e.target.value);
        const n = Number.parseInt(e.target.value, 10);
        if (Number.isFinite(n) && n >= 1 && n <= RECENTLY_UPDATED_MAX) onCommit(n);
      }}
    />
  );
}

function MathField({
  initial,
  onCommit,
  registerFlush,
  inputRef,
}: {
  initial: string;
  onCommit: (value: string) => void;
  registerFlush: (flush: () => void) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [value, setValue] = useState(initial);
  // `$$`가 든 값은 노드에 반영하지 않는다(필드 아래 오류) — 저장 문법이 깨져 다시 열면 문단이 된다.
  // 줄바꿈은 저장 시 공백으로 접힌다(foldMathLatex).
  const error = mathLatexError(value);
  const flush = useDebouncedCommit(value, (v) => {
    if (!mathLatexError(v)) onCommit(foldMathLatex(v));
  });
  registerFlush(flush);
  return (
    <div className="macro-config-field">
      <TextArea
        ref={inputRef}
        label="LaTeX"
        rows={3}
        className="macro-config-latex"
        placeholder="예: E = mc^2"
        spellCheck={false}
        value={value}
        error={error ?? undefined}
        onChange={(e) => setValue(e.target.value)}
      />
      <div className="macro-config-preview" aria-label="수식 미리보기">
        <MathPreview latex={foldMathLatex(value)} />
      </div>
    </div>
  );
}

export function MacroConfigPopover({ open, attrs, label, spaceId, onChange, onClose, onOpen }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const flushRef = useRef<() => void>(() => {});
  const reasonRef = useRef<MacroCloseReason>("outside");
  // 컨텍스트가 없으면(테스트 하네스 등) 받은 spaceId를 쓴다
  const context = useContext(MacroEditorContext);
  const effectiveSpace = spaceId ?? context.spaceId;
  const registerFlush = (flush: () => void) => {
    flushRef.current = flush;
  };

  const close = (reason: MacroCloseReason) => {
    flushRef.current();
    onClose(reason);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Radix는 문서 수준에서 ESC를 듣는다 — 그보다 먼저 사유만 적어 둔다(닫기는 onOpenChange가 한다)
    // 한글 조합을 확정하는 Enter·Esc는 팝오버 동작이 아니다(리뷰 M4)
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") reasonRef.current = "escape";
    if (event.key === "Enter" && !(event.target instanceof HTMLTextAreaElement)) {
      event.preventDefault();
      reasonRef.current = "done";
      close("done");
    }
  };

  const fieldKey = `${attrs.kind}`;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          reasonRef.current = "outside";
          onOpen();
          return;
        }
        const reason = reasonRef.current;
        reasonRef.current = "outside";
        close(reason);
      }}
      side="bottom"
      align="start"
      label={`${label} 설정`}
      className="macro-config"
      initialFocusRef={attrs.kind === "math" ? textAreaRef : inputRef}
      trigger={<span className="macro-config-anchor" aria-hidden="true" />}
    >
      {open ? (
        <div className="macro-config-body" onKeyDown={onKeyDown}>
          <div className="macro-config-title">{label}</div>
          {attrs.kind === "pagesByLabel" || attrs.kind === "propertiesReport" ? (
            <LabelField
              key={fieldKey}
              initial={attrs.value}
              spaceId={effectiveSpace}
              onCommit={(value) => onChange({ value })}
              registerFlush={registerFlush}
              inputRef={inputRef}
            />
          ) : null}
          {attrs.kind === "excerptInclude" ? (
            <PageTitleField
              key={fieldKey}
              initial={attrs.value}
              spaceId={effectiveSpace}
              onCommit={(value) => onChange({ value })}
              registerFlush={registerFlush}
              inputRef={inputRef}
            />
          ) : null}
          {attrs.kind === "recentlyUpdated" ? (
            <LimitField key={fieldKey} initial={attrs.limit} onCommit={(limit) => onChange({ limit })} inputRef={inputRef} />
          ) : null}
          {attrs.kind === "math" ? (
            <MathField
              key={fieldKey}
              initial={attrs.value}
              onCommit={(value) => onChange({ value })}
              registerFlush={registerFlush}
              inputRef={textAreaRef}
            />
          ) : null}
          <div className="macro-config-footer">
            <span className="macro-config-hint">변경 사항은 바로 반영됩니다</span>
            <Button
              size="small"
              variant="primary"
              onClick={() => {
                reasonRef.current = "done";
                close("done");
              }}
            >
              완료
            </Button>
          </div>
        </div>
      ) : null}
    </Popover>
  );
}
