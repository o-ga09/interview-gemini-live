import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, clampMinutes, parseSettings, serializeSettings } from "./settings";

describe("parseSettings", () => {
  it.each([
    { name: "未保存は既定値", raw: null },
    { name: "壊れた JSON は既定値", raw: "{" },
    { name: "null は既定値", raw: "null" },
  ])("$name", ({ raw }) => {
    expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it("保存した値を読み戻せる", () => {
    const s = { saveTranscript: true, recordAudio: true, maxMinutes: 45, monthlyMinutes: 600 };
    expect(parseSettings(serializeSettings(s))).toEqual(s);
  });

  it("範囲外・型違いの項目だけ既定値にする", () => {
    expect(
      parseSettings('{"saveTranscript":1,"recordAudio":"yes","maxMinutes":0,"monthlyMinutes":120}'),
    ).toEqual({
      saveTranscript: false,
      recordAudio: false,
      maxMinutes: 30,
      monthlyMinutes: 120,
    });
  });
});

describe("saveTranscript(opt-in)", () => {
  it("既定はオフで、true を明示したときだけオン", () => {
    expect(DEFAULT_SETTINGS.saveTranscript).toBe(false);
    expect(parseSettings('{"saveTranscript":true}').saveTranscript).toBe(true);
    expect(parseSettings('{"saveTranscript":"true"}').saveTranscript).toBe(false);
    expect(parseSettings("{}").saveTranscript).toBe(false);
  });
});

describe("clampMinutes", () => {
  it.each([
    { name: "範囲内はそのまま", input: 30, want: 30 },
    { name: "0 以下は 1", input: 0, want: 1 },
    { name: "大きすぎは上限", input: 5000, want: 1000 },
    { name: "小数は丸める", input: 29.6, want: 30 },
    { name: "NaN は 1", input: Number.NaN, want: 1 },
  ])("$name", ({ input, want }) => {
    expect(clampMinutes(input)).toBe(want);
  });
});
