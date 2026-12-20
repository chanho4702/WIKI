import { describe, expect, it } from "vitest";
import { applyCommentFormat, insertMention, mentionQueryAt } from "./commentFormatting";

const at = (value: string, start: number, end = start) => ({ value, selectionStart: start, selectionEnd: end });

describe("댓글 간단 서식", () => {
  it("굵게·코드는 선택을 감싸고, 다시 누르면 벗긴다", () => {
    const bold = applyCommentFormat(at("가 나 다", 2, 3), "bold");
    expect(bold).toEqual({ value: "가 **나** 다", selectionStart: 4, selectionEnd: 5 });
    expect(applyCommentFormat(bold, "bold").value).toBe("가 나 다");
    expect(applyCommentFormat(at("x", 1), "code")).toEqual({ value: "x`코드`", selectionStart: 2, selectionEnd: 4 });
  });

  it("링크는 글자를 라벨로, 주소를 고르면 주소를 대상으로 둔다", () => {
    expect(applyCommentFormat(at("문서", 0, 2), "link")).toEqual({
      value: "[문서](https://)", selectionStart: 5, selectionEnd: 13,
    });
    expect(applyCommentFormat(at("https://a.io", 0, 12), "link").value).toBe("[링크](https://a.io)");
  });

  it("목록은 선택한 줄마다 머리표를 붙이고, 모두 붙어 있으면 뗀다", () => {
    const listed = applyCommentFormat(at("하나\n둘\n셋", 0, 4), "list");
    expect(listed.value).toBe("- 하나\n- 둘\n셋");
    expect(applyCommentFormat(listed, "list").value).toBe("하나\n둘\n셋");
  });
});

describe("멘션 입력", () => {
  it("줄 머리·공백 뒤의 @만 멘션 검색어로 본다", () => {
    expect(mentionQueryAt("안녕 @김", 5)).toEqual({ start: 3, query: "김" });
    expect(mentionQueryAt("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionQueryAt("me@mail", 7)).toBeNull();
    expect(mentionQueryAt("@김 철", 4)).toBeNull();
  });

  it("검색어를 저장 문법으로 바꾸고 캐럿을 뒤로 옮긴다", () => {
    expect(insertMention("안녕 @김 반가워", 3, 5, "[@김철수](user:7)")).toEqual({
      value: "안녕 [@김철수](user:7) 반가워", selectionStart: 18, selectionEnd: 18,
    });
  });
});
