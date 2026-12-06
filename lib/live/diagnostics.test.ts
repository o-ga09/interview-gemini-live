import { afterEach, describe, expect, it, vi } from "vitest";
import { consoleLiveLog, errorCode, MAX_REASON_CHARS, safeText } from "./diagnostics";

describe("safeText", () => {
  it.each([
    ["URL", "failed https://a.example/x?k=1 now", "https://a.example"],
    ["wss URL", "wss://h.example/ws", "wss://h.example"],
    ["Bearer", "Authorization: Bearer abc123", "abc123"],
    ["ya29", "token ya29.a0-Abc_d", "ya29.a0"],
    ["JWT", "eyJhbGciOi.eyJzdWIi.sig", "eyJhbGciOi"],
    ["接続チケット", "ticket v1.sess-id.1790000000.macmac", "sess-id"],
  ])("%s を伏せる", (_n, input, leaked) => {
    const out = safeText(input);
    expect(out).toContain("[redacted]");
    expect(out).not.toContain(leaked);
  });

  it("長さを制限し、空白をまとめる", () => {
    expect(safeText("a".repeat(1000)).length).toBe(MAX_REASON_CHARS + 1);
    expect(safeText("a \n  b")).toBe("a b");
  });

  it("Error・Buffer・不明な値を文字列にする", () => {
    expect(safeText(new Error("boom"))).toBe("boom");
    expect(safeText(Buffer.from("reason"))).toBe("reason");
    expect(safeText(undefined)).toBe("");
  });
});

describe("errorCode / consoleLiveLog", () => {
  afterEach(() => vi.restoreAllMocks());

  it("errorCode は code だけを返す", () => {
    expect(errorCode(Object.assign(new Error("x"), { code: "ECONNRESET" }))).toBe("ECONNRESET");
    expect(errorCode(new Error("x"))).toBe("");
  });

  it("1 行の JSON に request_id を付けて出す", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    consoleLiveLog("hnd1::abc")("live upstream close", { code: 1008 });
    expect(JSON.parse(spy.mock.calls[0][0] as string)).toEqual({
      msg: "live upstream close",
      request_id: "hnd1::abc",
      code: 1008,
    });
  });
});
