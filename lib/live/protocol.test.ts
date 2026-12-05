import { describe, expect, it } from "vitest";
import {
  buildAudioChunk,
  buildAudioStreamEnd,
  defaultLiveEndpoint,
  liveUrl,
  parseDurationMs,
  parseServerMessage,
} from "./protocol";

describe("liveUrl", () => {
  it("接続チケットを ticket に付ける(特殊文字はエンコードする)", () => {
    const url = new URL(liveUrl("v1.a b+c", null, "wss://example.com/api/live"));
    expect(url.origin + url.pathname).toBe("wss://example.com/api/live");
    expect(url.searchParams.get("ticket")).toBe("v1.a b+c");
    expect(url.searchParams.has("resume")).toBe(false);
  });

  it("再接続ではハンドルを resume に付けて会話を再開する", () => {
    expect(liveUrl("t", "h-1", "ws://localhost:8787")).toBe(
      "ws://localhost:8787/?ticket=t&resume=h-1",
    );
  });

  it("setup はクライアントから送らない(プロキシがサーバー内で組み立てる)", async () => {
    const src = await import("./protocol");
    expect("buildSetup" in src).toBe(false);
  });
});

describe("defaultLiveEndpoint", () => {
  it("同じオリジンのプロキシ。https は wss、http は ws", () => {
    expect(defaultLiveEndpoint({ protocol: "https:", host: "app.example.com" })).toBe(
      "wss://app.example.com/api/live",
    );
    expect(defaultLiveEndpoint({ protocol: "http:", host: "localhost:3000" })).toBe(
      "ws://localhost:3000/api/live",
    );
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
