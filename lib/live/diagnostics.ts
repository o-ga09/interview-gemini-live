/**
 * Live プロキシの診断ログ。接続が失敗した原因(上流のクローズコード・理由、エラー)を Vercel のログで追えるようにする。
 * 出すのはイベント名・クローズコード・短い理由・所要時間・フレーム数だけ。チケット・アクセストークン・
 * システムインストラクション・音声/文字起こしの本文は出さない。
 */

/** 理由・エラーメッセージを 1 つ出すときの最大文字数 */
export const MAX_REASON_CHARS = 200;

export type LogFields = Record<string, string | number | boolean | null>;
export type LiveLog = (event: string, fields?: LogFields) => void;

/** URL・トークンらしき値(JWT・ya29.・Bearer・接続チケット)を伏せる */
const SECRET_LIKE =
  /https?:\/\/\S+|wss?:\/\/\S+|eyJ[\w-]+\.[\w-]+\.[\w-]*|ya29\.[\w.-]+|v1\.[\w-]+\.[\w-]+\.[\w-]+|bearer\s+\S+/gi;

/** ログに出してよい短い文字列にする(URL・トークンを伏せ、空白をまとめ、長さを制限する)。 */
export function safeText(value: unknown, max = MAX_REASON_CHARS): string {
  let s: string;
  if (value instanceof Error) s = value.message;
  else if (typeof value === "string") s = value;
  else if (value !== null && typeof value === "object" && "toString" in value) {
    s = String((value as { toString(): string }).toString());
  } else s = "";
  s = s.replace(SECRET_LIKE, "[redacted]").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** エラーのコード(ECONNRESET など)。無ければ空文字。 */
export function errorCode(err: unknown): string {
  if (typeof err === "object" && err !== null && "code" in err) {
    return safeText((err as { code: unknown }).code, 50);
  }
  return "";
}

/** 構造化ログ(1 行 JSON)を console に出す LiveLog。requestId は X-Vercel-Id。 */
export function consoleLiveLog(requestId: string | null): LiveLog {
  return (event, fields = {}) => {
    console.warn(JSON.stringify({ msg: event, request_id: requestId, ...fields }));
  };
}
