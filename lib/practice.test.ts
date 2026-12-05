import { describe, expect, it } from "vitest";
import { formatSpokenDuration, litBarCount } from "./practice";

describe("litBarCount", () => {
  it.each([
    { name: "無音は 0 本", level: 0, want: 0 },
    { name: "最大は全点灯", level: 1, want: 5 },
    { name: "0.8 は 4 本", level: 0.8, want: 4 },
    { name: "負数は 0 本に丸める", level: -0.5, want: 0 },
    { name: "1 超過は全点灯に丸める", level: 3, want: 5 },
  ])("$name", ({ level, want }) => {
    expect(litBarCount(level, 5)).toBe(want);
  });
});

describe("formatSpokenDuration", () => {
  it.each([
    { name: "12 分 30 秒", seconds: 750, want: "12 分 30 秒" },
    { name: "0 秒", seconds: 0, want: "0 分 0 秒" },
    { name: "負数は 0 に丸める", seconds: -5, want: "0 分 0 秒" },
  ])("$name", ({ seconds, want }) => {
    expect(formatSpokenDuration(seconds)).toBe(want);
  });
});
