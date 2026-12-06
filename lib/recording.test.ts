import { describe, expect, it, vi } from "vitest";
import { pickRecordingType, saveRecording, toContentType } from "./recording";

describe("pickRecordingType", () => {
  it("使える最初の形式を選ぶ(webm/opus を優先)", () => {
    expect(pickRecordingType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecordingType((m) => m === "audio/mp4")).toBe("audio/mp4");
  });
  it("どれも使えなければ null", () => {
    expect(pickRecordingType(() => false)).toBeNull();
  });
});

describe("toContentType", () => {
  it.each([
    ["audio/webm;codecs=opus", "audio/webm"],
    ["audio/mp4", "audio/mp4"],
    ["AUDIO/OGG; codecs=opus", "audio/ogg"],
    ["audio/wav", null],
    ["", null],
  ])("%s → %s", (mime, want) => {
    expect(toContentType(mime)).toBe(want);
  });
});

describe("saveRecording", () => {
  const blob = new Blob(["x"], { type: "audio/webm;codecs=opus" });
  const setup = (status = 200) => {
    const api = {
      create: vi.fn().mockResolvedValue({ uploadUrl: "https://r2.example/put" }),
      complete: vi.fn().mockResolvedValue(undefined),
    };
    const put = vi.fn().mockResolvedValue({ ok: status < 300 });
    return { api, put: put as unknown as typeof fetch, putMock: put };
  };

  it("開始 → 直接 PUT → 完了の順に行う", async () => {
    const { api, put, putMock } = setup();
    expect(await saveRecording(api, "s1", blob, put)).toBe(true);
    expect(api.create).toHaveBeenCalledWith("s1", "audio/webm");
    expect(putMock).toHaveBeenCalledWith("https://r2.example/put", {
      method: "PUT",
      headers: { "Content-Type": "audio/webm" },
      body: blob,
    });
    expect(api.complete).toHaveBeenCalledWith("s1");
  });

  it("空・未知の形式は何もしない", async () => {
    const { api, put } = setup();
    expect(await saveRecording(api, "s1", new Blob([], { type: "audio/webm" }), put)).toBe(false);
    expect(await saveRecording(api, "s1", new Blob(["x"], { type: "audio/wav" }), put)).toBe(false);
    expect(api.create).not.toHaveBeenCalled();
  });

  it("アップロードに失敗したら、完了を知らせずに例外", async () => {
    const { api, put } = setup(500);
    await expect(saveRecording(api, "s1", blob, put)).rejects.toThrow("アップロード");
    expect(api.complete).not.toHaveBeenCalled();
  });
});
