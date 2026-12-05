// public/audio の AudioWorklet を、Worklet のグローバル(AudioWorkletProcessor など)を用意して直接読み込みテストする。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Processor = {
  process(inputs: Float32Array[][], outputs?: Float32Array[][]): boolean;
  port: {
    postMessage: ReturnType<typeof vi.fn>;
    onmessage: ((e: { data: unknown }) => void) | null;
  };
};
type Ctor = new (options?: unknown) => Processor;

let registered: Record<string, Ctor>;

async function load(file: string, rate: number) {
  registered = {};
  vi.resetModules();
  vi.stubGlobal("sampleRate", rate);
  vi.stubGlobal(
    "AudioWorkletProcessor",
    class {
      port = { postMessage: vi.fn(), onmessage: null };
    },
  );
  vi.stubGlobal("registerProcessor", (name: string, ctor: Ctor) => {
    registered[name] = ctor;
  });
  await import(/* @vite-ignore */ `../../public/audio/${file}`);
}

afterEach(() => vi.unstubAllGlobals());

describe("capture-worklet(マイク → PCM 16kHz)", () => {
  const block = (n: number, f: (i: number) => number) => [
    [Float32Array.from({ length: n }, (_, i) => f(i))],
  ];

  it("48kHz の入力を 16kHz にして、100ms(1600 サンプル)ごとにメインスレッドへ送る", async () => {
    await load("capture-worklet.js", 48000);
    const p = new registered["pcm-capture"]();
    // 0.2 秒分(48kHz × 0.2 = 9600 サンプル)を 128 サンプルずつ
    for (let i = 0; i < 75; i++) p.process(block(128, () => 0.5));
    const calls = p.port.postMessage.mock.calls;
    expect(calls.length).toBe(2);
    const chunk = new Int16Array(calls[0][0] as ArrayBuffer);
    expect(chunk).toHaveLength(1600);
    // 先頭は補間の都合で 0 から立ち上がるが、そのあとは 0.5 → 約 16383
    expect(Math.abs(chunk[800] - 16383)).toBeLessThan(2);
  });

  it("16kHz の入力はそのまま(補間なし)で流す", async () => {
    await load("capture-worklet.js", 16000);
    const p = new registered["pcm-capture"]();
    for (let i = 0; i < 13; i++) p.process(block(128, (k) => Math.sin(k)));
    expect(p.port.postMessage).toHaveBeenCalledTimes(1);
  });

  it("入力が無い(マイクが外れた)ときも落ちずに動き続ける", async () => {
    await load("capture-worklet.js", 48000);
    const p = new registered["pcm-capture"]();
    expect(p.process([[]])).toBe(true);
    expect(p.process([])).toBe(true);
  });

  it("範囲外の値は丸める", async () => {
    await load("capture-worklet.js", 16000);
    const p = new registered["pcm-capture"]();
    for (let i = 0; i < 13; i++) p.process(block(128, () => 5));
    const chunk = new Int16Array(p.port.postMessage.mock.calls[0][0] as ArrayBuffer);
    expect(Math.max(...chunk)).toBe(32767);
  });
});

describe("playback-worklet(PCM 24kHz の再生)", () => {
  const out = (n = 128) => [[new Float32Array(n)]];
  const push = (p: Processor, samples: Float32Array) =>
    p.port.onmessage?.({ data: { type: "push", samples } });

  beforeEach(() => vi.useRealTimers());

  it("24kHz のコンテキストなら、ためたサンプルをそのまま出力し、空になると無音", async () => {
    await load("playback-worklet.js", 24000);
    const p = new registered["pcm-playback"]();
    push(
      p,
      Float32Array.from({ length: 200 }, () => 0.25),
    );
    const o1 = out();
    p.process([], o1);
    expect(o1[0][0][0]).toBeCloseTo(0.25);
    expect(o1[0][0][127]).toBeCloseTo(0.25);
    const o2 = out();
    p.process([], o2);
    expect(o2[0][0][71]).toBeCloseTo(0.25); // 200 サンプル目まで
    expect(o2[0][0][72]).toBe(0);
    expect(o2[0][0][127]).toBe(0);
  });

  it("48kHz のコンテキストでは 2 倍の長さに伸ばして再生する", async () => {
    await load("playback-worklet.js", 48000);
    const p = new registered["pcm-playback"]();
    push(
      p,
      Float32Array.from({ length: 64 }, () => 0.5),
    );
    const o = out();
    p.process([], o);
    expect(o[0][0][100]).toBeCloseTo(0.5);
    expect(o[0][0][127]).toBeCloseTo(0.5, 0);
  });

  it("clear で未再生のサンプルを捨てる(割り込み)", async () => {
    await load("playback-worklet.js", 24000);
    const p = new registered["pcm-playback"]();
    push(p, new Float32Array(1000).fill(0.5));
    p.port.onmessage?.({ data: { type: "clear" } });
    const o = out();
    p.process([], o);
    expect(Math.max(...o[0][0])).toBe(0);
  });
});
