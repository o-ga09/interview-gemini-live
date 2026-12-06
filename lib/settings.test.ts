import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings, serializeSettings } from "./settings";

describe("parseSettings", () => {
  it.each([
    { name: "未保存は既定値", raw: null },
    { name: "壊れた JSON は既定値", raw: "{" },
    { name: "null は既定値", raw: "null" },
  ])("$name", ({ raw }) => {
    expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it("保存した値を読み戻せる", () => {
    const s = { saveTranscript: true, recordAudio: true };
    expect(parseSettings(serializeSettings(s))).toEqual(s);
  });

  it("型違いの項目は既定値にし、旧版の項目(最大時間など)は無視する", () => {
    expect(parseSettings('{"saveTranscript":1,"recordAudio":"yes","maxMinutes":45}')).toEqual({
      saveTranscript: false,
      recordAudio: false,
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
