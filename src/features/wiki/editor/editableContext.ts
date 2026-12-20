import { createContext, useContext } from "react";
import type { Editor } from "@tiptap/react";

/**
 * 편집기가 지금 본문을 고칠 수 있는지 — WikiEditor가 `editable` 프롭으로 내려 준다.
 *
 * NodeView 안에서 `editor.isEditable`을 렌더 중에 읽으면 안 되는 이유: `setEditable(x, false)`는 이벤트를
 * 내지 않아 이미 그려진 NodeView가 다시 그려지지 않는다. 복구 확인 동안 잠갔다가 풀어도 토글 제목·이미지
 * 크기 조절이 읽기 전용으로 남았다(리뷰). React 컨텍스트는 포털로 그려지는 NodeView까지 바뀐 값을 전한다
 * (MacroEditorContext와 같은 경로).
 */
export const EditorEditableContext = createContext<boolean | null>(null);

/** NodeView가 문서를 바꾸는 컨트롤을 열지 판정한다. 컨텍스트가 없으면(단독 렌더·테스트) 편집기 값을 따른다. */
export function useEditorEditable(editor: Editor): boolean {
  const editable = useContext(EditorEditableContext);
  return editable ?? editor.isEditable;
}
