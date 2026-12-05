import { describe, expect, it } from "vitest";
import {
  LIVE_ENDPOINT,
  buildAudioChunk,
  buildAudioStreamEnd,
  buildSetup,
  liveUrl,
  parseDurationMs,
  parseServerMessage,
} from "./protocol";

describe("liveUrl", () => {
  it("エフェメラルトークンを access_token に付ける(特殊文字はエンコードする)", () => {
    const url = new URL(liveUrl("auth_tokens/a b+c"));
    expect(url.origin + url.pathname).toBe(LIVE_ENDPOINT);
    expect(url.searchParams.get("access_token")).toBe("auth_tokens/a b+c");
  });

  it("接続先を差し替えられる(テスト用サーバー)", () => {
    expect(liveUrl("t", "ws://localhost:8787")).toBe("ws://localhost:8787/?access_token=t");
  });
});

describe("buildSetup", () => {
  it("初回は空の sessionResumption と、スライディングウィンドウの圧縮を送る", () => {
    expect(JSON.parse(buildSetup("gemini-4-live"))).toEqual({
      setup: {
        model: "models/gemini-4-live",
        sessionResumption: {},
        contextWindowCompression: { slidingWindow: {} },
      },
    });
  });

  it("再接続ではハンドルを渡して会話を再開する", () => {
    const setup = JSON.parse(buildSetup("models/gemini-4-live", "h-1")).setup;
    expect(setup.model).toBe("models/gemini-4-live");
    expect(setup.sessionResumption).toEqual({ handle: "h-1" });
  });

  it("システムインストラクションはクライアントから送らない(トークンに固定済み)", () => {
    expect(buildSetup("m")).not.toContain("systemInstruction");
  });
});

describe("音声の送信メッセージ", () => {
  it("PCM 16kHz として送る", () => {
    expect(JSON.parse(buildAudioChunk("AAAA"))).toEqual({
      realtimeInput: { audio: { data: "AAAA", mimeType: "audio/pcm;rate=16000" } },
    });
  });
  it("マイクを切るときは audioStreamEnd", () => {
    expect(JSON.parse(buildAudioStreamEnd())).toEqual({ realtimeInput: { audioStreamEnd: true } });
  });
});

describe("parseDurationMs", () => {
  it.each([
    { in: "50s", want: 50000 },
    { in: "1.5s", want: 1500 },
    { in: "abc", want: null },
    { in: 5, want: null },
    { in: undefined, want: null },
  ])("$in → $want", ({ in: v, want }) => {
    expect(parseDurationMs(v)).toBe(want);
  });
});

describe("parseServerMessage", () => {
  it("setupComplete", () => {
    expect(parseServerMessage({ setupComplete: {} })).toEqual([{ type: "setupComplete" }]);
  });

  it("応答音声(複数パート)と出力の文字起こしを取り出す", () => {
    const events = parseServerMessage({
      serverContent: {
        modelTurn: {
          parts: [
            { inlineData: { mimeType: "audio/pcm;rate=24000", data: "QQ==" } },
            { inlineData: { data: "Qg==" } },
            { text: "音声以外のパートは無視" },
            { inlineData: { data: "" } },
          ],
        },
        outputTranscription: { text: "こんにちは" },
      },
    });
    expect(events).toEqual([
      { type: "audio", base64: "QQ==" },
      { type: "audio", base64: "Qg==" },
      { type: "outputTranscript", text: "こんにちは" },
    ]);
  });

  it("入力の文字起こし・割り込み・生成完了・ターン完了", () => {
    expect(
      parseServerMessage({
        serverContent: {
          inputTranscription: { text: "はい" },
          interrupted: true,
          generationComplete: true,
          turnComplete: true,
        },
      }),
    ).toEqual([
      { type: "inputTranscript", text: "はい" },
      { type: "interrupted" },
      { type: "generationComplete" },
      { type: "turnComplete" },
    ]);
  });

  it("空の文字起こしは捨てる", () => {
    expect(parseServerMessage({ serverContent: { inputTranscription: { text: "" } } })).toEqual([]);
  });

  it("goAway は残り時間をミリ秒にする", () => {
    expect(parseServerMessage({ goAway: { timeLeft: "50s" } })).toEqual([
      { type: "goAway", timeLeftMs: 50000 },
    ]);
    expect(parseServerMessage({ goAway: {} })).toEqual([{ type: "goAway", timeLeftMs: null }]);
  });

  it("再開ハンドルは resumable のときだけ使う", () => {
    expect(
      parseServerMessage({ sessionResumptionUpdate: { newHandle: "h", resumable: true } }),
    ).toEqual([{ type: "resumption", handle: "h" }]);
    expect(
      parseServerMessage({ sessionResumptionUpdate: { newHandle: "h", resumable: false } }),
    ).toEqual([{ type: "resumption", handle: null }]);
    expect(parseServerMessage({ sessionResumptionUpdate: { resumable: true } })).toEqual([
      { type: "resumption", handle: null },
    ]);
  });

  it.each([null, undefined, 1, "x", [], { unknown: 1 }])(
    "未知・不正なメッセージ(%j)は無視する",
    (raw) => {
      expect(parseServerMessage(raw)).toEqual([]);
    },
  );
});
