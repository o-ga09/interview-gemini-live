import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api/client";
import type { TranscriptTurn } from "./api/types";
import {
  type FinishApi,
  evaluationBody,
  evaluationFailureNotice,
  generateEvaluation,
  isAlreadyEvaluated,
  saveEndedSession,
  transcriptNotice,
  turnsToSave,
} from "./session-finish";

const turns: TranscriptTurn[] = [
  { seq: 0, speaker: "interviewer", text: "質問", spokenAt: "2026-12-05T10:00:00Z" },
  { seq: 1, speaker: "candidate", text: "回答", spokenAt: "2026-12-05T10:00:10Z" },
];

describe("文字起こしの保存(opt-in)", () => {
  it("保存する設定なら turns をそのまま送り、評価の本文は不要", () => {
    expect(turnsToSave(turns, true)).toBe(turns);
    expect(evaluationBody(turns, true)).toBeUndefined();
  });

  it("保存しない設定なら turns は空で終了だけ記録し、評価にはメモリ上の turns を渡す", () => {
    expect(turnsToSave(turns, false)).toEqual([]);
    expect(evaluationBody(turns, false)).toEqual({ turns });
  });
});

describe("isAlreadyEvaluated", () => {
  it.each([
    {
      name: "409(生成済み)は成功扱い",
      err: new ApiError("conflict", "評価は生成済みです。", 409),
      want: true,
    },
    { name: "502 は失敗", err: new ApiError("upstream_error", "x", 502), want: false },
    { name: "通信失敗は失敗", err: new ApiError("internal_error", "x", 0), want: false },
    { name: "ApiError 以外は失敗", err: new Error("x"), want: false },
  ])("$name", ({ err, want }) => {
    expect(isAlreadyEvaluated(err)).toBe(want);
  });
});

describe("案内の文言", () => {
  it("保存していないときは、評価が作れなくなることを伝える", () => {
    expect(evaluationFailureNotice(false)).toContain("作れなくなります");
    expect(evaluationFailureNotice(true)).toContain("あとで生成できます");
  });

  it("練習前に、文字起こしを保存するかを伝える", () => {
    expect(transcriptNotice(false)).toContain("保存されません");
    expect(transcriptNotice(true)).toContain("保存されます");
  });
});

describe("saveEndedSession / generateEvaluation", () => {
  const make = (over: Partial<FinishApi> = {}) => {
    const api = {
      saveTranscript: vi.fn().mockResolvedValue({}),
      createEvaluation: vi.fn().mockResolvedValue({}),
      ...over,
    };
    return api as typeof api & FinishApi;
  };
  const endedAt = new Date("2026-12-05T10:30:00Z");

  it("保存する設定: turns を送って終了を記録し、評価は本文なしで依頼する", async () => {
    const api = make();
    await saveEndedSession(api, "s1", turns, endedAt, true);
    expect(api.saveTranscript).toHaveBeenCalledWith("s1", {
      status: "completed",
      endedAt: "2026-12-05T10:30:00.000Z",
      turns,
    });
    expect(await generateEvaluation(api, "s1", turns, true)).toBeNull();
    expect(api.createEvaluation).toHaveBeenCalledWith("s1", undefined);
  });

  it("保存しない設定: turns は送らず(終了の記録だけ)、評価にはメモリ上の turns を渡す", async () => {
    const api = make();
    await saveEndedSession(api, "s1", turns, endedAt, false);
    expect(api.saveTranscript).toHaveBeenCalledWith("s1", expect.objectContaining({ turns: [] }));
    await generateEvaluation(api, "s1", turns, false);
    expect(api.createEvaluation).toHaveBeenCalledWith("s1", { turns });
  });

  it("文字起こしが無ければ評価を依頼しない", async () => {
    const api = make();
    expect(await generateEvaluation(api, "s1", [], true)).toBeNull();
    expect(api.createEvaluation).not.toHaveBeenCalled();
  });

  it("評価の失敗はメッセージを返す(画面で再試行できる)", async () => {
    const api = make({
      createEvaluation: vi
        .fn()
        .mockRejectedValue(new ApiError("upstream_error", "評価の生成に失敗しました。", 502)),
    });
    expect(await generateEvaluation(api, "s1", turns, true)).toBe("評価の生成に失敗しました。");
  });

  it("評価が生成済み(409)なら成功として扱う", async () => {
    const api = make({
      createEvaluation: vi
        .fn()
        .mockRejectedValue(new ApiError("conflict", "評価は生成済みです。", 409)),
    });
    expect(await generateEvaluation(api, "s1", turns, true)).toBeNull();
  });

  it("保存の失敗は例外のまま呼び出し側に返す(画面で「もう一度保存する」)", async () => {
    const api = make({
      saveTranscript: vi.fn().mockRejectedValue(new ApiError("internal_error", "x", 0)),
    });
    await expect(saveEndedSession(api, "s1", turns, endedAt, true)).rejects.toThrow("x");
  });
});
