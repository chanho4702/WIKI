import Table from "@tiptap/extension-table";
import type { Node as PMNode } from "@tiptap/pm/model";

/**
 * 표 마크다운 직렬화 — tiptap-markdown 0.8.10 내장 표 직렬화기를 대체한다(버전 고정, editor/CLAUDE.md).
 *
 * ## 왜 대체하는가
 *
 * 내장 직렬화기는 셀 내용을 `renderInline`으로 그대로 쓰는데, 텍스트 이스케이프(prosemirror-markdown
 * `esc`)는 `|`를 건드리지 않는다. 그래서 셀 안의 `x \| y`(GFM 이스케이프)가 한 번 저장하면 맨 `x | y`가
 * 되어 셀이 둘로 쪼개지고, 다음 저장에서 넘친 칸이 통째로 사라졌다(사용자 문서·이관 문서 공통 —
 * WIKI-2 노션 골든 왕복에서 실측).
 *
 * 셀을 렌더하는 동안 글자 쓰기 통로(`esc`·`text`)를 감싸 글자 속 `|`를 `\|`로 쓴다. 렌더가 끝난 `out`을
 * 뒤에서 고치면 안 된다 — prosemirror-markdown이 닫는 마크를 `out` 위치 기준으로 끼워 넣어서(지연 닫기)
 * 길이가 바뀌면 `**p \| q**`가 `**p \|** *`로 깨진다(실측).
 *
 * GFM 표 규칙상 셀의 `\|`는 인라인 파싱 **전에** `|`로 풀린다 — 인라인 코드·링크 안도 같다. 파싱 쪽
 * markdown-it도 그렇게 읽는다(코드 스팬 `a\|b` → 코드 `a|b`, 실측). 그래서 코드 마크 안의 `|`도 예외 없이
 * 이스케이프한다. 글자 역슬래시는 `esc`가 먼저 두 개로 쓰므로, 그 뒤 파이프에 하나를 더 붙여도
 * 글자 역슬래시 + 셀 내용 `|`로 정확히 읽힌다.
 *
 * 그 밖의 동작(구분 행, 빈 셀, 표현 못 하는 표의 폴백)은 내장 직렬화기와 같게 둔다 — 기존 문서의 왕복
 * 결과를 바꾸지 않기 위해서다(`markdown.migrationGolden.test.ts`·`tableSpanBridge.test.ts`).
 */

/** prosemirror-markdown MarkdownSerializerState 중 여기서 쓰는 면. */
interface SerializerState {
  inTable: boolean;
  esc(text: string, startOfLine?: boolean): string;
  text(text: string, escape?: boolean): void;
  write(content: string): void;
  ensureNewLine(): void;
  closeBlock(node: PMNode): void;
  renderInline(parent: PMNode): void;
}

const PIPE = /\|/g;

export function escapeCellPipes(value: string): string {
  return value.replace(PIPE, "\\|");
}

/**
 * 셀 하나를 렌더하는 동안만 글자 통로를 감싼다. 이스케이프하는 글자는 `esc` 결과에(역슬래시가 먼저
 * 두 개가 된 뒤라 순서가 맞다), 이스케이프 없이 쓰는 글자(인라인 코드 내용·마크 구분자·링크 주소)는
 * `text(…, false)` 입구에서 바꾼다.
 */
function renderCell(state: SerializerState, content: PMNode): void {
  const esc = state.esc;
  const text = state.text;
  state.esc = (value, startOfLine) => escapeCellPipes(esc.call(state, value, startOfLine));
  state.text = (value, escape = true) =>
    escape ? text.call(state, value, true) : text.call(state, escapeCellPipes(value), false);
  try {
    state.renderInline(content);
  } finally {
    state.esc = esc;
    state.text = text;
  }
}

function hasSpan(cell: PMNode): boolean {
  return (cell.attrs.colspan as number) > 1 || (cell.attrs.rowspan as number) > 1;
}

function children(node: PMNode): PMNode[] {
  const out: PMNode[] = [];
  node.forEach((child) => out.push(child));
  return out;
}

/** 내장 직렬화기의 isMarkdownSerializable과 같은 판정 — 헤더 행 + 병합 없음 + 셀당 블록 하나. */
function isMarkdownSerializable(table: PMNode): boolean {
  const [first, ...body] = children(table);
  if (!first) return false;
  if (children(first).some((cell) => cell.type.name !== "tableHeader" || hasSpan(cell) || cell.childCount > 1)) {
    return false;
  }
  return !body.some((row) =>
    children(row).some((cell) => cell.type.name === "tableHeader" || hasSpan(cell) || cell.childCount > 1),
  );
}

export const MarkdownTable = Table.extend({
  addStorage() {
    return {
      ...this.parent?.(),
      markdown: {
        serialize(state: SerializerState, node: PMNode) {
          if (!isMarkdownSerializable(node)) {
            // 내장 동작과 같다: html 모드가 꺼져 있으면(우리 설정) 자리표시만 남긴다. 병합은 tableSpanBridge가
            // 직렬화 전에 마커 셀로 펴 두므로 정상 문서는 여기 오지 않는다.
            console.warn('Tiptap Markdown: "table" node is only available in html mode');
            state.write("[table]");
            state.closeBlock(node);
            return;
          }
          state.inTable = true;
          node.forEach((row, _rowOffset, rowIndex) => {
            state.write("| ");
            row.forEach((cell, _cellOffset, cellIndex) => {
              if (cellIndex) state.write(" | ");
              const content = cell.firstChild;
              if (content && content.textContent.trim()) {
                renderCell(state, content);
              }
            });
            state.write(" |");
            state.ensureNewLine();
            if (!rowIndex) {
              state.write(`| ${Array.from({ length: row.childCount }, () => "---").join(" | ")} |`);
              state.ensureNewLine();
            }
          });
          state.closeBlock(node);
          state.inTable = false;
        },
        parse: {
          // markdown-it 표 규칙이 처리한다(`\|`는 셀 내용 `|`로 읽힌다)
        },
      },
    };
  },
});
