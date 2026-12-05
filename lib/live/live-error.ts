/** 面接官との接続まわりのエラー。message は画面にそのまま出せる日本語。 */
export type LiveErrorKind =
  | "mic-denied"
  | "mic-unavailable"
  | "unsupported"
  | "connect-failed"
  | "disconnected";

const messages: Record<LiveErrorKind, string> = {
  "mic-denied":
    "マイクを使えません。ブラウザのアドレスバーでマイクを許可してから、もう一度お試しください。",
  "mic-unavailable": "マイクが見つかりません。マイクを接続してから、もう一度お試しください。",
  unsupported: "このブラウザは音声通話に対応していません。最新の Chrome をお使いください。",
  "connect-failed":
    "面接官に接続できませんでした。ネットワークを確認して、もう一度お試しください。",
  disconnected: "面接官との接続が切れました。",
};

export class LiveError extends Error {
  constructor(
    readonly kind: LiveErrorKind,
    /** 再試行で会話を続けられる(再開ハンドルがある) */
    readonly retryable = false,
  ) {
    super(messages[kind]);
    this.name = "LiveError";
  }
}
