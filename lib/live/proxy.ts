/**
 * Live API プロキシ(app/api/live/route.ts)のロジック。副作用のない関数と、Go の内部 API の呼び出しだけを持つ。
 *
 * ブラウザは接続チケット(POST /api/sessions の token)だけを持つ。システムインストラクションと
 * Google のアクセストークンは Go の内部 API が返し、このサーバー内でだけ使う。ブラウザへは渡さない。
 */
import { createHmac } from "node:crypto";

/** Go の内部 API が期待するプロキシ共有トークンのヘッダー(internal/api/live.go と揃える) */
export const PROXY_TOKEN_HEADER = "x-live-proxy-token";
export const LIVE_SETUP_PATH = "/api/internal/live-setup";

/**
 * Go の内部 API を呼ぶための共有トークン。LIVE_TICKET_SECRET から派生させる
 * (internal/liveticket の ProxyToken と同じ HMAC-SHA256("live-proxy") の hex)。
 */
export function proxyToken(secret: string): string {
  return createHmac("sha256", secret).update("live-proxy").digest("hex");
}

/** Go の内部 API の応答。url / accessToken / setup はブラウザへ返さない。 */
export type LiveSetup = {
  url: string;
  accessToken: string;
  setup: { setup: Record<string, unknown> };
};

/** 内部 API の失敗。status はブラウザへ返す HTTP ステータス。詳細は含めない。 */
export class LiveSetupError extends Error {
  constructor(readonly status: 401 | 404 | 409 | 500 | 502) {
    super(`live setup failed: ${status}`);
    this.name = "LiveSetupError";
  }
}

/** Go の内部 API のステータスを、ブラウザに返すステータスにする。想定外はすべて 502。 */
function toClientStatus(goStatus: number): LiveSetupError["status"] {
  switch (goStatus) {
    case 401:
    case 404:
    case 409:
      return goStatus;
    default:
      return 502;
  }
}

export type FetchLiveSetupOptions = {
  /** Go の Route Handler がある同じデプロイの origin(例: https://example.vercel.app) */
  origin: string;
  ticket: string;
  /** LIVE_TICKET_SECRET。未設定は 500(設定ミス) */
  secret: string | undefined;
  /** Vercel の Deployment Protection を越えるための値(あれば) */
  bypassSecret?: string;
  fetchFn?: typeof fetch;
};

/** 接続チケットを Go の内部 API で検証し、Live API への接続情報を得る。 */
export async function fetchLiveSetup(opts: FetchLiveSetupOptions): Promise<LiveSetup> {
  if (!opts.secret) throw new LiveSetupError(500);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    [PROXY_TOKEN_HEADER]: proxyToken(opts.secret),
  };
  if (opts.bypassSecret) headers["x-vercel-protection-bypass"] = opts.bypassSecret;

  let res: Response;
  try {
    res = await (opts.fetchFn ?? fetch)(new URL(LIVE_SETUP_PATH, opts.origin), {
      method: "POST",
      headers,
      body: JSON.stringify({ ticket: opts.ticket }),
      cache: "no-store",
    });
  } catch {
    throw new LiveSetupError(502);
  }
  if (!res.ok) throw new LiveSetupError(toClientStatus(res.status));

  const body: unknown = await res.json().catch(() => null);
  if (!isLiveSetup(body)) throw new LiveSetupError(502);
  return body;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isLiveSetup(v: unknown): v is LiveSetup {
  return (
    isRecord(v) &&
    typeof v.url === "string" &&
    // 接続先は wss(テストなどの ws も許す)だけ。それ以外のスキームへは接続しない
    /^wss?:\/\//.test(v.url) &&
    typeof v.accessToken === "string" &&
    v.accessToken !== "" &&
    isRecord(v.setup) &&
    isRecord(v.setup.setup)
  );
}

/** 再接続のとき、前回のセッションの再開ハンドルを setup に載せる(会話の文脈を引き継ぐ)。元のオブジェクトは変えない。 */
export function withResumeHandle(
  setup: LiveSetup["setup"],
  handle: string | null,
): LiveSetup["setup"] {
  if (!handle) return setup;
  const inner = setup.setup;
  const resumption = isRecord(inner.sessionResumption) ? inner.sessionResumption : {};
  return { setup: { ...inner, sessionResumption: { ...resumption, handle } } };
}

/**
 * ブラウザから届いたフレームを Live API へ流してよいか検査する。
 * `setup` はサーバーが送る(システムインストラクションを差し替えさせない)ので、ブラウザ発のものは捨てる。
 * JSON オブジェクト以外も捨てる。流してよければ文字列を、捨てるなら null を返す。
 */
export function sanitizeClientFrame(raw: string): string | null {
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(msg) || "setup" in msg) return null;
  return raw;
}

export type ConnectParams = { ticket: string; resumeHandle: string | null };

/** WebSocket の接続 URL から接続チケットと再開ハンドルを取り出す。チケットが無ければ null。 */
export function parseConnectParams(url: URL): ConnectParams | null {
  const ticket = url.searchParams.get("ticket");
  if (!ticket) return null;
  return { ticket, resumeHandle: url.searchParams.get("resume") || null };
}
