import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHARE,
  currentQuestion,
  formatSpokenDuration,
  interviewerStatus,
  latestInterviewerText,
  litBarCount,
  progressPercent,
  remainingSeconds,
  rmsLevel,
  scopesFromShare,
  toTurns,
} from "./practice";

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

describe("scopesFromShare", () => {
  it("既定(志望先・職歴スキル)では自己 PR を含めない", () => {
    expect(scopesFromShare(DEFAULT_SHARE)).toEqual([
      "target",
      "workHistory",
      "skills",
      "education",
    ]);
  });

  it("すべて外すと空配列(プロフィールを使わない)", () => {
    expect(scopesFromShare({ target: false, career: false, selfPr: false })).toEqual([]);
  });
});

describe("remainingSeconds / progressPercent", () => {
  it.each([
    { name: "経過分を引く", total: 1200, elapsed: 450, remaining: 750, progress: 37.5 },
    { name: "超過しても 0 / 100", total: 1200, elapsed: 1500, remaining: 0, progress: 100 },
    { name: "総時間 0 は 100%", total: 0, elapsed: 0, remaining: 0, progress: 100 },
  ])("$name", ({ total, elapsed, remaining, progress }) => {
    expect(remainingSeconds(total, elapsed)).toBe(remaining);
    expect(progressPercent(total, elapsed)).toBe(progress);
  });
});

describe("currentQuestion / latestInterviewerText", () => {
  const msgs = [
    { id: "0", speaker: "interviewer" as const, text: "q1" },
    { id: "1", speaker: "user" as const, text: "a1" },
    { id: "2", speaker: "interviewer" as const, text: "q2" },
  ];

  it.each([
    { name: "面接官の発話数", input: msgs, total: 8, want: 2 },
    { name: "発話前は 1", input: [], total: 8, want: 1 },
    { name: "総数を超えない", input: msgs, total: 1, want: 1 },
  ])("質問番号: $name", ({ input, total, want }) => {
    expect(currentQuestion(input, total)).toBe(want);
  });

  it("字幕は面接官の最新の発話", () => {
    expect(latestInterviewerText(msgs)).toBe("q2");
    expect(latestInterviewerText([])).toBeUndefined();
  });
});

describe("toTurns", () => {
  it("開始時刻 + 経過秒を発話時刻にし、user を candidate にする", () => {
    const turns = toTurns(
      [
        { id: "a", speaker: "interviewer", text: "q", atSeconds: 5 },
        { id: "b", speaker: "user", text: "a", atSeconds: 20 },
      ],
      new Date("2026-12-05T10:00:00Z"),
    );
    expect(turns).toEqual([
      { seq: 0, speaker: "interviewer", text: "q", spokenAt: "2026-12-05T10:00:05.000Z" },
      { seq: 1, speaker: "candidate", text: "a", spokenAt: "2026-12-05T10:00:20.000Z" },
    ]);
  });
});

describe("rmsLevel", () => {
  it.each([
    { name: "無音(128 一定)は 0", input: [128, 128, 128, 128], want: 0 },
    { name: "空は 0", input: [], want: 0 },
    { name: "振幅最大は 1 に丸める", input: [0, 255, 0, 255], want: 1 },
  ])("$name", ({ input, want }) => {
    expect(rmsLevel(input)).toBe(want);
  });

  it("小さな音は 0〜1 の間", () => {
    const level = rmsLevel([128, 138, 118, 138, 118]);
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThan(1);
  });
});

describe("interviewerStatus", () => {
  const q = { id: "0", speaker: "interviewer" as const, text: "q" };
  const a = { id: "1", speaker: "user" as const, text: "a" };

  it.each([
    { name: "面接官が最後に話した", input: [q], paused: false, want: "話しています…" },
    { name: "自分が最後に話した", input: [q, a], paused: false, want: "聞いています…" },
    { name: "まだ誰も話していない", input: [], paused: false, want: "聞いています…" },
    { name: "一時停止中は優先して示す", input: [q], paused: true, want: "一時停止中" },
  ])("$name", ({ input, paused, want }) => {
    expect(interviewerStatus(input, paused)).toBe(want);
  });
});
