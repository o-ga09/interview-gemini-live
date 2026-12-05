import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64, bytesToFloat32, floatToInt16, pcm16ToBytes } from "./pcm";

describe("pcm", () => {
  it("Base64 の往復で元に戻る(大きなデータも)", () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it("Int16 はリトルエンディアンのバイト列になる", () => {
    expect(Array.from(pcm16ToBytes(new Int16Array([1, -2, 0x1234])))).toEqual([
      0x01, 0x00, 0xfe, 0xff, 0x34, 0x12,
    ]);
  });

  it("バイト列から Float32(-1〜1)へ。端数の 1 バイトは捨てる", () => {
    const f = bytesToFloat32(new Uint8Array([0x00, 0x40, 0x00, 0x80, 0xff]));
    expect(f).toHaveLength(2);
    expect(f[0]).toBeCloseTo(0.5);
    expect(f[1]).toBe(-1);
  });

  it("Float32 → Int16 は範囲を丸める", () => {
    expect(Array.from(floatToInt16([0, 1, -1, 2, -2]))).toEqual([0, 32767, -32768, 32767, -32768]);
  });

  it("Int16 → バイト → Float32 → Int16 でほぼ元に戻る", () => {
    const src = new Int16Array([0, 1000, -1000, 32767, -32768]);
    const back = floatToInt16(bytesToFloat32(pcm16ToBytes(src)));
    src.forEach((v, i) => expect(Math.abs(back[i] - v)).toBeLessThanOrEqual(1));
  });
});
