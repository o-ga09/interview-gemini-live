import { describe, expect, it } from "vitest";
import { isWeightTotalValid, totalWeight } from "./skill";

describe("totalWeight", () => {
  it.each([
    { name: "空配列は 0", input: [], want: 0 },
    {
      name: "合計 100",
      input: [{ weight: 30 }, { weight: 30 }, { weight: 25 }, { weight: 15 }],
      want: 100,
    },
    {
      name: "合計 110(デザインのエラー例)",
      input: [{ weight: 40 }, { weight: 40 }, { weight: 30 }],
      want: 110,
    },
  ])("$name", ({ input, want }) => {
    expect(totalWeight(input)).toBe(want);
  });
});

describe("isWeightTotalValid", () => {
  it.each([
    { name: "100 は有効", input: 100, want: true },
    { name: "110 は無効", input: 110, want: false },
    { name: "99 は無効", input: 99, want: false },
    { name: "0 は無効", input: 0, want: false },
  ])("$name", ({ input, want }) => {
    expect(isWeightTotalValid(input)).toBe(want);
  });
});
