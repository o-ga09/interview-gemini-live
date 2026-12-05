import { describe, expect, it } from "vitest";
import type { Evaluation, Session } from "./api/types";
import {
  averageScore,
  criterionViews,
  durationSeconds,
  filterBySkill,
  formatDurationJa,
  formatSessionDate,
  skillFilterOptions,
  toSessionSummary,
  toTranscriptMessages,
  verdictOf,
} from "./session-view";

const evaluation = (scores: Array<[number, number]>): Evaluation => ({
  id: "e",
  sessionId: "s",
  scores: scores.map(([score, maxScore], i) => ({
    criterion: `基準${i + 1}`,
    score,
    maxScore,
    comment: "c",
  })),
  summary: "",
  method: "m",
  createdAt: "2026-12-05T00:00:00Z",
});

const session = (over: Partial<Session> = {}): Session => ({
  id: "s1",
  skillId: "k1",
  model: "m",
  status: "completed",
  startedAt: "2026-12-05T10:30:00Z",
  endedAt: "2026-12-05T10:49:42Z",
  ...over,
});

describe("averageScore", () => {
  it.each([
    { name: "評価なしは null", input: null, want: null },
    { name: "基準なしは null", input: evaluation([]), want: null },
    {
      name: "5 点満点の平均",
      input: evaluation([
        [4, 5],
        [3, 5],
      ]),
      want: 3.5,
    },
    {
      name: "満点が違う基準は 5 点満点に揃える",
      input: evaluation([
        [8, 10],
        [3, 5],
      ]),
      want: 3.5,
    },
  ])("$name", ({ input, want }) => {
    expect(averageScore(input)).toBe(want);
  });
});

describe("verdictOf / criterionViews", () => {
  it.each([
    { name: "4.0 は良かった点", score: 4, want: "good" },
    { name: "3.99 は改善点", score: 3.99, want: "improve" },
  ])("$name", ({ score, want }) => {
    expect(verdictOf(score)).toBe(want);
  });

  it("基準ごとに判定とラベルを付ける", () => {
    const [a, b] = criterionViews(
      evaluation([
        [4.2, 5],
        [3.4, 5],
      ]),
    );
    expect(a).toMatchObject({ name: "基準1", verdict: "good", verdictLabel: "良かった点" });
    expect(b).toMatchObject({ verdict: "improve", verdictLabel: "改善点" });
  });
});

describe("durationSeconds / formatDurationJa", () => {
  it.each([
    { name: "終了していれば秒数", input: session(), want: 1182 },
    { name: "未終了は null", input: session({ endedAt: null }), want: null },
    {
      name: "終了が開始より前は null",
      input: session({ endedAt: "2026-12-05T10:00:00Z" }),
      want: null,
    },
  ])("durationSeconds: $name", ({ input, want }) => {
    expect(durationSeconds(input)).toBe(want);
  });

  it.each([
    { name: "分と秒", input: 1182, want: "19分42秒" },
    { name: "秒は 2 桁", input: 125, want: "2分05秒" },
    { name: "不明は —", input: null, want: "—" },
  ])("formatDurationJa: $name", ({ input, want }) => {
    expect(formatDurationJa(input)).toBe(want);
  });
});

describe("formatSessionDate", () => {
  it("日本時間で整形する(UTC 10:30 → JST 19:30)", () => {
    expect(formatSessionDate("2026-12-05T10:30:00Z")).toBe("2026/12/05 19:30");
  });

  it("日付をまたぐ(UTC 16:00 → 翌日 JST 01:00)", () => {
    expect(formatSessionDate("2026-12-05T16:00:00Z")).toBe("2026/12/06 01:00");
  });
});

describe("toSessionSummary / filterBySkill", () => {
  it("スキル名・日時・所要時間・総合点を組み立てる", () => {
    expect(toSessionSummary(session(), "人事面接", evaluation([[4, 5]]))).toMatchObject({
      skillName: "人事面接",
      date: "2026/12/05 19:30",
      duration: "19分42秒",
      score: 4,
    });
  });

  it("スキルで絞り込む(null はすべて)", () => {
    const rows = [{ skillId: "a" }, { skillId: "b" }, { skillId: "a" }];
    expect(filterBySkill(rows, "a")).toHaveLength(2);
    expect(filterBySkill(rows, null)).toHaveLength(3);
  });
});

describe("toTranscriptMessages", () => {
  it("seq 順に並べ、candidate を user にする", () => {
    const out = toTranscriptMessages([
      { seq: 1, speaker: "candidate", text: "b", spokenAt: "x" },
      { seq: 0, speaker: "interviewer", text: "a", spokenAt: "x" },
    ]);
    expect(out).toEqual([
      { id: "0", speaker: "interviewer", text: "a" },
      { id: "1", speaker: "user", text: "b" },
    ]);
  });
});

describe("skillFilterOptions", () => {
  it("スキルを重複なく初出の順に返す", () => {
    const row = (skillId: string, skillName: string) =>
      toSessionSummary(session({ skillId }), skillName, null);
    expect(skillFilterOptions([row("a", "A"), row("b", "B"), row("a", "A")])).toEqual([
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ]);
  });
});

describe("評価なしのセッション", () => {
  it("総合点は null", () => {
    expect(toSessionSummary(session(), "A", null).score).toBeNull();
  });
});
