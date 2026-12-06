// 実際の LiveSession を、Live API を再現したモックサーバー(mocks/live-server.ts)に WebSocket でつなぐ。
// 音声デバイスだけを偽物(FakeAudio)にして、接続・文字起こし・再接続・GoAway・エラーを確認する。
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type MockLiveServer, startMockLiveServer } from "@/mocks/live-server";
import type { LiveStatus, LiveTranscriptEvent } from "./live-client";
import { LiveError } from "./live-error";
import { type AudioIO, LiveSession } from "./live-session";

class FakeAudio implements AudioIO {
  played = 0;
  cleared = 0;
  micEnabled = true;
  paused = false;
  closed = false;
  emit: (pcm: Int16Array) => void = () => {};
  endMic: () => void = () => {};
  denyWith: LiveError | null = null;

  async start(onChunk: (pcm: Int16Array) => void, onMicEnded: () => void) {
    if (this.denyWith) throw this.denyWith;
    this.emit = onChunk;
    this.endMic = onMicEnded;
  }
  play() {
    this.played++;
  }
  clearPlayback() {
    this.cleared++;
  }
  setMicEnabled(e: boolean) {
    this.micEnabled = e;
  }
  setPaused(p: boolean) {
    this.paused = p;
  }
  close() {
    this.closed = true;
  }
  /** 録音した音声(録音に対応する実装だけが持つ) */
  recorded: Blob | null = null;
  async stopRecording() {
    return this.recorded;
  }
}

const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
};

let server: MockLiveServer;
beforeEach(async () => {
  server = await startMockLiveServer({ chunkIntervalMs: 5, chunksPerUserTurn: 3 });
});
afterEach(async () => {
  await server.close();
});

function setup(ticket: string, retryDelaysMs: number[] = [20, 20]) {
  const audio = new FakeAudio();
  const events: LiveTranscriptEvent[] = [];
  const statuses: LiveStatus[] = [];
  const session = new LiveSession(
    {
      ticket,
      endpoint: server.url,
      onTranscript: (e) => events.push(e),
      onStatus: (s) => statuses.push(s),
    },
    { audio, createSocket: (url) => new WebSocket(url), retryDelaysMs },
  );
  const text = (speaker: LiveTranscriptEvent["speaker"]) =>
    events
      .filter((e) => e.speaker === speaker && e.kind === "chunk")
      .map((e) => e.text)
      .join("");
  const phases = () => statuses.map((s) => s.phase);
  return { audio, events, statuses, session, text, phases };
}

describe("接続と対話", () => {
  it("接続チケットでプロキシにつなぎ(setup は送らない)、面接官の最初の発話が文字起こしと音声で届く", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    await until(() => t.events.some((e) => e.kind === "turn-end"));
    expect(server.stats.setups).toEqual([{ handle: null }]);
    expect(t.text("interviewer")).toContain("本日はよろしくお願いします");
    expect(t.audio.played).toBeGreaterThan(0);
    expect(t.phases()).toEqual(["live"]);
    t.session.close();
    expect(t.audio.closed).toBe(true);
  });

  it("マイク音声を PCM 16kHz で送ると、自分の発話と次の質問が文字起こしされる", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    await until(() => t.events.some((e) => e.kind === "turn-end"));
    for (let i = 0; i < 3; i++) t.audio.emit(new Int16Array(1600));
    await until(() => t.text("interviewer").includes("特に力を入れた"));
    expect(server.stats.mimeTypes).toEqual(["audio/pcm;rate=16000"]);
    expect(t.text("user")).toContain("バックエンドエンジニア");
    t.session.close();
  });

  it("ミュート・一時停止中はマイク音声を送らず、audioStreamEnd を送る", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    t.session.setMicEnabled(false);
    t.audio.emit(new Int16Array(1600));
    await until(() => server.stats.audioStreamEnds === 1);
    expect(t.audio.micEnabled).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(server.stats.audioChunks).toBe(0);

    t.session.setMicEnabled(true);
    t.session.setPaused(true);
    t.audio.emit(new Int16Array(1600));
    expect(t.audio.paused).toBe(true);
    await until(() => server.stats.audioStreamEnds === 2);
    await new Promise((r) => setTimeout(r, 50));
    expect(server.stats.audioChunks).toBe(0);

    t.session.setPaused(false);
    t.audio.emit(new Int16Array(1600));
    await until(() => server.stats.audioChunks === 1);
    t.session.close();
  });

  it("割り込み: 再生キューを空にし、そのターンの残りの音声は捨てる。次のターンからは再生する", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    await until(() => t.audio.played > 0); // 面接官が話し始めてから遮る
    t.session.interrupt();
    expect(t.audio.cleared).toBe(1);
    const playedAtInterrupt = t.audio.played;
    const textAtInterrupt = t.text("interviewer");
    await until(() => t.events.some((e) => e.kind === "turn-end"));
    expect(t.audio.played).toBe(playedAtInterrupt); // 遮ったターンの音声は再生しない
    expect(t.text("interviewer")).toBe(textAtInterrupt); // 遮ったあとの文字は出さない
    for (let i = 0; i < 3; i++) t.audio.emit(new Int16Array(1600));
    await until(() => t.audio.played > playedAtInterrupt); // 次のターンは再生する
    t.session.close();
  });

  it("サーバーからの割り込み(interrupted)で再生キューを空にする", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    // 面接官が話している最中にユーザーが話し始める
    t.audio.emit(new Int16Array(1600));
    await until(() => t.audio.cleared > 0);
    t.session.close();
  });
});

describe("再接続", () => {
  it("GoAway で再開ハンドルを使って新しい接続に切り替え、会話が続く", async () => {
    const t = setup("mock-goaway");
    await t.session.start();
    await until(() => server.stats.setups.length === 2);
    await until(() => t.phases().filter((p) => p === "live").length === 2);
    expect(server.stats.setups[1].handle).toBe("mock-handle-1");
    expect(t.phases()).toEqual(["live", "reconnecting", "live"]);
    // 古い接続が閉じられたあとも、新しい接続で会話が続く
    await new Promise((r) => setTimeout(r, 2700));
    for (let i = 0; i < 3; i++) t.audio.emit(new Int16Array(1600));
    await until(() => t.text("interviewer").includes("特に力を入れた"));
    expect(t.phases()).toEqual(["live", "reconnecting", "live"]); // 古い接続の切断で状態が乱れない
    t.session.close();
  });

  it("突然の切断でも、ハンドルで再開する", async () => {
    const t = setup("mock-drop");
    await t.session.start();
    await until(() => server.stats.setups.length === 2);
    await until(() => t.phases().filter((p) => p === "live").length === 2);
    expect(server.stats.setups[1].handle).toBe("mock-handle-1");
    expect(t.phases()).toEqual(["live", "reconnecting", "live"]);
    t.session.close();
  });

  it("再接続が続けて失敗したら接続エラー(再試行できる)になり、retry で再び試す", async () => {
    const t = setup("mock-dropall", [10, 10]);
    await t.session.start();
    await until(() => t.statuses.some((s) => s.phase === "error"));
    const error = t.statuses.find((s) => s.phase === "error");
    expect(error?.phase === "error" && error.error.kind).toBe("disconnected");
    expect(error?.phase === "error" && error.error.retryable).toBe(true);
    expect(server.stats.setups).toHaveLength(3); // 最初 + 再試行 2 回

    const before = server.stats.setups.length;
    t.session.retry();
    await until(() => server.stats.setups.length > before);
    t.session.close();
  });

  it("close 後は再接続しない", async () => {
    const t = setup("mock-drop");
    await t.session.start();
    t.session.close();
    await new Promise((r) => setTimeout(r, 1200));
    expect(server.stats.setups).toHaveLength(1);
    expect(t.phases()).toEqual(["live"]);
  });
});

describe("エラー", () => {
  it("認証エラー(無効なトークン)は開始失敗(connect-failed)になり、マイクを閉じる", async () => {
    const t = setup("invalid");
    await expect(t.session.start()).rejects.toMatchObject({ kind: "connect-failed" });
    expect(t.audio.closed).toBe(true);
  });

  it("開始失敗のとき、原因の手がかり(切断コード)を画面のメッセージとログに残す", async () => {
    const logs: { message: string; fields: Record<string, unknown> }[] = [];
    const audio = new FakeAudio();
    const session = new LiveSession(
      { ticket: "invalid", endpoint: server.url, onTranscript: () => {} },
      {
        audio,
        createSocket: (url) => new WebSocket(url),
        log: (message, fields) => logs.push({ message, fields }),
      },
    );
    const err = await session.start().catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: "connect-failed" });
    expect(logs[0]?.message).toBe("live socket lost");
    expect(logs[0]?.fields).toMatchObject({ firstConnect: true });
    if (logs[0]?.fields.code !== undefined) {
      expect((err as LiveError).message).toContain(`切断コード ${logs[0].fields.code}`);
    }
  });

  it("マイクを使えない場合は、接続せずに LiveError で失敗する", async () => {
    const t = setup("ticket-ok");
    t.audio.denyWith = new LiveError("mic-denied");
    await expect(t.session.start()).rejects.toMatchObject({ kind: "mic-denied" });
    expect(server.stats.connections).toBe(0);
  });

  it("接続先に届かない場合は connect-failed", async () => {
    await server.close();
    const t = setup("ticket-ok");
    await expect(t.session.start()).rejects.toMatchObject({ kind: "connect-failed" });
    server = await startMockLiveServer(); // afterEach の close 用
  });

  it("面接中にマイクが外れたら、再試行できない接続エラーを通知する", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    t.audio.endMic();
    const error = t.statuses.find((s) => s.phase === "error");
    expect(error?.phase === "error" && error.error.kind).toBe("mic-unavailable");
    expect(error?.phase === "error" && error.error.retryable).toBe(false);
    t.session.close();
  });

  it("再開ハンドルが無いまま切れたら、再試行できない接続エラーになる", async () => {
    // setup 直後(ハンドルが届く前)に切れるケースを、ハンドルを送らないサーバーで再現する
    const t = setup("ticket-ok");
    await t.session.start();
    (t.session as unknown as { handle: string | null }).handle = null;
    server.dropAll();
    await until(() => t.statuses.some((s) => s.phase === "error"));
    const error = t.statuses.find((s) => s.phase === "error");
    expect(error?.phase === "error" && error.error.retryable).toBe(false);
    t.session.close();
  });
});

describe("割り込みの誤動作", () => {
  it("面接官が話していないときに遮っても、次の発話は捨てない", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    await until(() => t.events.some((e) => e.kind === "turn-end")); // 最初の発話が終わるまで待つ
    t.session.interrupt();
    const played = t.audio.played;
    for (let i = 0; i < 3; i++) t.audio.emit(new Int16Array(1600));
    await until(() => t.text("interviewer").includes("特に力を入れた"));
    expect(t.audio.played).toBeGreaterThan(played);
    t.session.close();
  });
});

describe("録音(F-12)", () => {
  it("録音した音声を、接続を閉じる前に受け取れる", async () => {
    const t = setup("ticket-ok");
    t.audio.recorded = new Blob(["x"], { type: "audio/webm" });
    await t.session.start();
    expect(await t.session.stopRecording()).toBe(t.audio.recorded);
    expect(t.audio.closed).toBe(false);
    t.session.close();
  });

  it("録音に対応しない AudioIO や、録音していないときは null", async () => {
    const t = setup("ticket-ok");
    await t.session.start();
    expect(await t.session.stopRecording()).toBeNull();
    t.session.close();
  });
});
