import { describe, expect, it, vi } from "vitest";
import {
  fetchLiveSetup,
  LiveSetupError,
  parseConnectParams,
  PROXY_TOKEN_HEADER,
  proxyToken,
  sanitizeClientFrame,
  withResumeHandle,
  type LiveSetup,
} from "./proxy";

const SECRET = "0123456789abcdef0123456789abcdef";

const liveSetup: LiveSetup = {
  url: "wss://aiplatform.googleapis.com/ws/x",
  accessToken: "sa-token",
  setup: { setup: { model: "m", sessionResumption: {} } },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("proxyToken", () => {
  it("Go の liveticket.ProxyToken と同じ値になる", () => {
    // openssl dgst -sha256 -hmac <secret> に "live-proxy" を与えた値。internal/liveticket/liveticket_test.go と同じ期待値
    expect(proxyToken(SECRET)).toBe(
      "3f990e3ece96ff86d2ecbeac7fb9f24bc4a0ca3e7f984e99833d2dcfaed2c3a6",
    );
  });

  it("鍵が違えば別の値になる", () => {
    expect(proxyToken("ffffffffffffffffffffffffffffffff")).not.toBe(proxyToken(SECRET));
  });
});

describe("fetchLiveSetup", () => {
  const base = { origin: "https://app.example.test", ticket: "v1.sid.123.sig", secret: SECRET };

  it("チケットとプロキシトークンを内部 API へ送り、接続情報を返す", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(liveSetup));
    await expect(fetchLiveSetup({ ...base, fetchFn })).resolves.toEqual(liveSetup);

    const [url, init] = fetchFn.mock.calls[0];
    expect(String(url)).toBe("https://app.example.test/api/internal/live-setup");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ ticket: "v1.sid.123.sig" });
    expect(init.headers[PROXY_TOKEN_HEADER]).toBe(proxyToken(SECRET));
    expect(init.headers["x-vercel-protection-bypass"]).toBeUndefined();
  });

  it("Deployment Protection の bypass 値があれば付ける", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(liveSetup));
    await fetchLiveSetup({ ...base, bypassSecret: "bypass", fetchFn });
    expect(fetchFn.mock.calls[0][1].headers["x-vercel-protection-bypass"]).toBe("bypass");
  });

  it.each([
    ["チケット不正", 401, 401],
    ["セッションなし", 404, 404],
    ["終了済み", 409, 409],
    ["Vertex AI の失敗(Go が 502)", 502, 502],
    ["Go の内部エラー", 500, 502],
    ["想定外の 400", 400, 502],
  ])("%s(Go が %i)はブラウザへ %i で返す", async (_name, goStatus, want) => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse({ code: "x", message: "detail" }, goStatus));
    await expect(fetchLiveSetup({ ...base, fetchFn })).rejects.toMatchObject({ status: want });
  });

  it("鍵が未設定なら内部 API を呼ばず 500", async () => {
    const fetchFn = vi.fn();
    await expect(fetchLiveSetup({ ...base, secret: undefined, fetchFn })).rejects.toMatchObject({
      status: 500,
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("通信に失敗したら 502", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error("network down"));
    await expect(fetchLiveSetup({ ...base, fetchFn })).rejects.toBeInstanceOf(LiveSetupError);
    await expect(fetchLiveSetup({ ...base, fetchFn })).rejects.toMatchObject({ status: 502 });
  });

  it.each([
    ["JSON でない", new Response("<html>")],
    ["url が無い", jsonResponse({ ...liveSetup, url: undefined })],
    ["wss でも ws でもない接続先", jsonResponse({ ...liveSetup, url: "https://example.test/ws" })],
    ["アクセストークンが空", jsonResponse({ ...liveSetup, accessToken: "" })],
    ["setup が無い", jsonResponse({ ...liveSetup, setup: {} })],
  ])("応答が不正(%s)なら 502", async (_name, res) => {
    const fetchFn = vi.fn().mockResolvedValue(res);
    await expect(fetchLiveSetup({ ...base, fetchFn })).rejects.toMatchObject({ status: 502 });
  });

  it("エラーにチケットやトークンを含めない", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ message: "detail" }, 401));
    const err = await fetchLiveSetup({ ...base, fetchFn }).catch((e: Error) => e);
    expect(String((err as Error).message)).not.toContain(base.ticket);
    expect(String((err as Error).message)).not.toContain(SECRET);
  });
});

describe("withResumeHandle", () => {
  it("ハンドルがあれば sessionResumption に載せる(元は変えない)", () => {
    const out = withResumeHandle(liveSetup.setup, "handle-1");
    expect(out.setup.sessionResumption).toEqual({ handle: "handle-1" });
    expect(out.setup.model).toBe("m");
    expect(liveSetup.setup.setup.sessionResumption).toEqual({});
  });

  it("ハンドルが無ければそのまま", () => {
    expect(withResumeHandle(liveSetup.setup, null)).toBe(liveSetup.setup);
  });
});

describe("sanitizeClientFrame", () => {
  it.each([
    ["音声の入力", '{"realtimeInput":{"audio":{"data":"AAA","mimeType":"audio/pcm;rate=16000"}}}'],
    ["テキストの入力", '{"clientContent":{"turns":[],"turnComplete":true}}'],
  ])("%s は流す", (_name, frame) => {
    expect(sanitizeClientFrame(frame)).toBe(frame);
  });

  it.each([
    [
      "setup(システムインストラクションの差し替え)",
      '{"setup":{"systemInstruction":{"parts":[{"text":"x"}]}}}',
    ],
    ["setup と他のキーの同居", '{"realtimeInput":{},"setup":{}}'],
    ["JSON でない", "not json"],
    ["配列", "[]"],
    ["文字列", '"setup"'],
    ["null", "null"],
    ["空", ""],
  ])("%s は捨てる", (_name, frame) => {
    expect(sanitizeClientFrame(frame)).toBeNull();
  });
});

describe("parseConnectParams", () => {
  it("チケットと再開ハンドルを取り出す", () => {
    expect(parseConnectParams(new URL("https://x.test/api/live?ticket=t1&resume=h1"))).toEqual({
      ticket: "t1",
      resumeHandle: "h1",
    });
  });

  it("再開ハンドルは省略できる", () => {
    expect(parseConnectParams(new URL("https://x.test/api/live?ticket=t1"))).toEqual({
      ticket: "t1",
      resumeHandle: null,
    });
  });

  it.each([
    "https://x.test/api/live",
    "https://x.test/api/live?ticket=",
    "https://x.test/api/live?resume=h",
  ])("チケットが無ければ null(%s)", (url) => {
    expect(parseConnectParams(new URL(url))).toBeNull();
  });
});
