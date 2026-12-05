/**
 * ブラウザ ⇔ Vertex AI Live API の WebSocket 中継。
 * `ws` の WebSocket と同じ最小のインターフェースだけに依存し、テストでは偽物を渡せる。
 */
import { sanitizeClientFrame } from "./proxy";

/** `ws` の WebSocket のうち、中継に使う部分 */
export interface SocketLike {
  readonly readyState: number;
  on(event: "open", listener: () => void): unknown;
  on(
    event: "message",
    listener: (data: { toString(): string }, isBinary: boolean) => void,
  ): unknown;
  on(event: "close", listener: (code: number) => void): unknown;
  on(event: "error", listener: () => void): unknown;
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
};

/**
 * 2 つのソケットを中継する。
 * - 上流が開いたら setup を送り、それまでにブラウザから届いたフレームを順に流す
 * - ブラウザ発の `setup` は捨てる(sanitizeClientFrame)
 * - 上流のフレームは、バイナリ(JSON)でもテキストに直してブラウザへ送る(ブラウザ側で Blob を扱わなくてよい)
 * - どちらかが閉じたら、もう一方も閉じる(理由の文字列は伝えない)
 */
export function relay({ client, upstream, setupMessage }: RelayOptions): void {
  const pending: string[] = [];
  let upstreamOpen = false;
  let closed = false;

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
  };

  const toUpstream = (text: string) => {
    if (upstream.readyState === OPEN) upstream.send(text);
  };

  upstream.on("open", () => {
    upstreamOpen = true;
    upstream.send(setupMessage);
    for (const frame of pending.splice(0)) toUpstream(frame);
  });

  upstream.on("message", (data) => {
    if (client.readyState === OPEN) client.send(data.toString());
  });

  client.on("message", (data) => {
    const frame = sanitizeClientFrame(data.toString());
    if (frame === null) return;
    if (upstreamOpen) return toUpstream(frame);
    if (pending.length >= MAX_PENDING_FRAMES) return closeBoth(CLOSE_INTERNAL_ERROR);
    pending.push(frame);
  });

  client.on("close", (code) => closeBoth(code));
  upstream.on("close", (code) => closeBoth(code));
  client.on("error", () => closeBoth(CLOSE_INTERNAL_ERROR));
  upstream.on("error", () => closeBoth(CLOSE_INTERNAL_ERROR));
}
