import { describe, expect, it } from "vitest";
import { formatScore, scoreRatio } from "./score";

describe("scoreRatio", () => {
  it.each([
    { name: "満点は 100", score: 5, want: 100 },
    { name: "4.0 は 80", score: 4, want: 80 },
    { name: "0 は 0", score: 0, want: 0 },
    { name: "負数は 0 に丸める", score: -1, want: 0 },
    { name: "満点超過は 100 に丸める", score: 6, want: 100 },
  ])("$name", ({ score, want }) => {
    expect(scoreRatio(score)).toBe(want);
  });

  it("満点が 0 以下なら 0", () => {
    expect(scoreRatio(3, 0)).toBe(0);
  });
});

describe("formatScore", () => {
  it.each([
    { name: "整数は小数 1 桁にそろえる", score: 4, want: "4.0" },
    { name: "小数第 2 位は丸める", score: 3.84, want: "3.8" },
  ])("$name", ({ score, want }) => {
    expect(formatScore(score)).toBe(want);
  });
});
