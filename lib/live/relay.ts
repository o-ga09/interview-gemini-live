/**
 * ブラウザ ⇔ Vertex AI Live API の WebSocket 中継。
 * `ws` の WebSocket と同じ最小のインターフェースだけに依存し、テストでは偽物を渡せる。
 */
import { errorCode, safeText, type LiveLog } from "./diagnostics";
import { sanitizeClientFrame } from "./proxy";

/** `ws` の WebSocket のうち、中継に使う部分 */
export interface SocketLike {
  readonly readyState: number;
  on(event: "open", listener: () => void): unknown;
  on(
    event: "message",
    listener: (data: { toString(): string }, isBinary: boolean) => void,
  ): unknown;
  on(event: "close", listener: (code: number, reason?: { toString(): string }) => void): unknown;
  on(event: "error", listener: (err?: unknown) => void): unknown;
  send(data: string): void;
  close(code?: number): void;
}

const OPEN = 1;
/** 接続前にブラウザから届いたフレームを溜める上限(超えたら切る) */
const MAX_PENDING_FRAMES = 64;
/** 異常終了のときに相手へ送るクローズコード(内部エラー)。理由の文字列は送らない */
const CLOSE_INTERNAL_ERROR = 1011;

/** そのまま相手へ伝えてよいクローズコードか(予約済みの 1005/1006/1015 などは send できない) */
function relayableCloseCode(code: number): boolean {
  return (
    (code >= 1000 && code <= 1003) ||
    (code >= 1007 && code <= 1011) ||
    (code >= 3000 && code <= 4999)
  );
}

function closeCodeFor(code: number): number {
  return relayableCloseCode(code) ? code : CLOSE_INTERNAL_ERROR;
}

export type RelayOptions = {
  client: SocketLike;
  upstream: SocketLike;
  /** 上流が開いたら最初に送る setup メッセージ(JSON 文字列) */
  setupMessage: string;
  /** 診断ログの出力先(省略時は出さない) */
  log?: LiveLog;
};

/**
 * 2 つのソケットを中継する。
 * - 上流が開いたら setup を送り、それまでにブラウザから届いたフレームを順に流す
 * - ブラウザ発の `setup` は捨てる(sanitizeClientFrame)
 * - 上流のフレームは、バイナリ(JSON)でもテキストに直してブラウザへ送る(ブラウザ側で Blob を扱わなくてよい)
 * - どちらかが閉じたら、もう一方も閉じる(理由の文字列は伝えない)
 * - 返す Promise は両方が閉じたときに解決する(呼び出し側が接続の間、関数を生かしておくために待つ)
 */
export function relay({
  client,
  upstream,
  setupMessage,
  log = () => {},
}: RelayOptions): Promise<void> {
  const startedAt = Date.now();
  let upstreamFrames = 0;
  let setupComplete = false;
  const pending: string[] = [];
  let upstreamOpen = false;
  let closed = false;
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });

  const closeBoth = (code: number) => {
    if (closed) return;
    closed = true;
    const c = closeCodeFor(code);
    for (const s of [client, upstream]) {
      try {
        s.close(c);
      } catch {
        // すでに閉じている
      }
    }
    finish();
  };

  const toUpstream = (text: string) => {
    if (upstream.readyState === OPEN) upstream.send(text);
  };

  upstream.on("open", () => {
    log("live upstream open", { elapsed_ms: Date.now() - startedAt });
    upstreamOpen = true;
    upstream.send(setupMessage);
    for (const frame of pending.splice(0)) toUpstream(frame);
  });

  upstream.on("message", (data) => {
    const text = data.toString();
    upstreamFrames++;
    if (!setupComplete && text.includes("setupComplete")) setupComplete = true;
    if (client.readyState === OPEN) client.send(text);
  });

  client.on("message", (data) => {
    const frame = sanitizeClientFrame(data.toString());
    if (frame === null) return;
    if (upstreamOpen) return toUpstream(frame);
    if (pending.length >= MAX_PENDING_FRAMES) {
      log("live pending frames overflow", { elapsed_ms: Date.now() - startedAt });
      return closeBoth(CLOSE_INTERNAL_ERROR);
    }
    pending.push(frame);
  });

  // 切れた原因を追えるよう、どちら側がどのコード・理由で閉じたかを残す(理由は短く、URL・トークンを伏せる)
  const closeFields = (code: number, reason?: { toString(): string }) => ({
    code,
    reason: safeText(reason),
    elapsed_ms: Date.now() - startedAt,
    upstream_open: upstreamOpen,
    setup_complete: setupComplete,
    upstream_frames: upstreamFrames,
    closed_by_peer: !closed,
  });
  client.on("close", (code, reason) => {
    log("live client close", closeFields(code, reason));
    closeBoth(code);
  });
  upstream.on("close", (code, reason) => {
    log("live upstream close", closeFields(code, reason));
    closeBoth(code);
  });
  client.on("error", (err) => {
    log("live client error", { error: safeText(err), error_code: errorCode(err) });
    closeBoth(CLOSE_INTERNAL_ERROR);
  });
  upstream.on("error", (err) => {
    log("live upstream error", {
      error: safeText(err),
      error_code: errorCode(err),
      upstream_open: upstreamOpen,
    });
    closeBoth(CLOSE_INTERNAL_ERROR);
  });

  return done;
}
