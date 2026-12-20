import { Select } from "@chanho/react";
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { Copy, WrapText, ListOrdered } from "lucide-react";
import { CodeLineNumbers } from "../../components/CodeLineNumbers";
import { showsLineNumbers, useCodeBlockPrefs } from "../../lib/codeBlockPrefs";
import { CODE_LANGUAGES } from "../../lib/codeLanguages";
import { useEditorEditable } from "../editableContext";

/**
 * 코드 블록 NodeView — 언어 선택 · 줄 번호 · 줄바꿈 토글 · 복사.
 *
 * 툴바는 블록 **아래**에 둔다(기획 P4, 캡처 `기능들.png`). 예전엔 우상단에 절대 배치라
 * 코드 첫 줄을 가렸다.
 *
 * 줄 번호·줄바꿈은 문서가 아니라 보는 사람에게 붙는 설정이다(기획 P1) — 여기서 토글해도
 * `Page.body`는 바뀌지 않는다.
 */
export function CodeBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  // 언어는 문서 속성이다 — 본문을 고칠 수 없는 동안(복구 확인 전 등)은 바꾸지 못하게 한다. 줄 번호·줄바꿈·복사는 보는 사람 설정이라 둔다.
  const editable = useEditorEditable(editor);
  const language = (node.attrs.language as string | null) ?? "plaintext";
  // 기존 문서에 목록에 없는 언어값이 저장돼 있을 수 있다 — 옵션에 동적으로 추가해 값이 사라지지 않게 한다
  const languages = CODE_LANGUAGES.includes(language) ? CODE_LANGUAGES : [language, ...CODE_LANGUAGES];
  const options = languages.map((lang) => ({ value: lang, label: lang }));
  const { prefs, toggle } = useCodeBlockPrefs();
  const numbered = showsLineNumbers(prefs);

  const copy = () => {
    void navigator.clipboard.writeText(node.textContent);
  };

  return (
    <NodeViewWrapper
      className={`code-block-view${numbered ? " code-block-view--numbered" : ""}${
        prefs.wrap ? " code-block-view--wrap" : ""
      }`}
    >
      <div className="code-block-body">
        {numbered && <CodeLineNumbers code={node.textContent} />}
        <pre>
          <NodeViewContent as="code" />
        </pre>
      </div>
      <div className="code-block-toolbar" contentEditable={false}>
        {/* 언어가 40종 가까이라 검색을 붙인다. 라벨은 스크린리더용(CSS에서 감춤) */}
        <Select
          className="code-block-language"
          size="compact"
          label="코드 언어"
          searchable
          searchPlaceholder="언어 찾기"
          value={language}
          options={options}
          disabled={!editable}
          onValueChange={(next: string) => {
            if (editable) updateAttributes({ language: next === "plaintext" ? null : next });
          }}
        />
        <button
          type="button"
          aria-label="줄바꿈"
          aria-pressed={prefs.wrap}
          title="줄바꿈"
          onClick={() => toggle("wrap")}
        >
          <WrapText size={16} aria-hidden />
        </button>
        <button
          type="button"
          aria-label="줄 번호"
          aria-pressed={prefs.lineNumbers}
          title={prefs.wrap ? "줄바꿈이 켜져 있어 줄 번호가 표시되지 않습니다" : "줄 번호"}
          onClick={() => toggle("lineNumbers")}
        >
          <ListOrdered size={16} aria-hidden />
        </button>
        <button type="button" aria-label="코드 복사" title="코드 복사" onClick={copy}>
          <Copy size={16} aria-hidden />
        </button>
      </div>
    </NodeViewWrapper>
  );
}
