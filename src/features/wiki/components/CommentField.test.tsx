import { describe, expect, it } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommentField } from "./CommentField";

const USERS = [
  { id: "1", name: "이서연" },
  { id: "2", name: "이서준" },
  { id: "3", name: "이도윤" },
];

function Harness() {
  const [value, setValue] = useState("");
  return <CommentField label="코멘트 작성" value={value} onChange={setValue} users={USERS} />;
}

describe("CommentField 멘션 자동완성", () => {
  it("후보가 줄면 하이라이트가 처음으로 돌아가 Enter가 남은 후보를 고른다", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = screen.getByRole("textbox", { name: "코멘트 작성" });
    await user.type(field, "@이");
    await user.keyboard("{ArrowDown}{ArrowDown}"); // 세 번째(이도윤)
    expect(screen.getByRole("option", { name: "이도윤" })).toHaveAttribute("aria-selected", "true");

    await user.type(field, "서준");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: "이서준" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    expect(field).toHaveValue("[@이서준](user:2) ");
  });
});
