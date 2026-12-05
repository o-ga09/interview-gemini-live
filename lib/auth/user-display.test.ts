import { describe, expect, it } from "vitest";
import { toUserDisplay } from "./user-display";

describe("toUserDisplay", () => {
  it.each([
    [
      "名前とメールがある",
      { name: "山田 太郎", email: "taro@example.com" },
      { name: "山田 太郎", email: "taro@example.com", initial: "山" },
    ],
    [
      "名前が無ければメールのローカル部を使う",
      { name: null, email: "taro@example.com" },
      { name: "taro", email: "taro@example.com", initial: "T" },
    ],
    [
      "前後の空白は取り除く",
      { name: "  Taro  ", email: " taro@example.com " },
      { name: "Taro", email: "taro@example.com", initial: "T" },
    ],
    ["どちらも無い", {}, { name: "ユーザー", email: null, initial: "ユ" }],
    ["ユーザーが未定義", undefined, { name: "ユーザー", email: null, initial: "ユ" }],
  ])("%s", (_label, input, want) => {
    expect(toUserDisplay(input)).toEqual(want);
  });
});
