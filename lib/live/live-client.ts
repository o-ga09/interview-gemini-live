/**
 * 面接官(Gemini Live API)との接続の境界。
 * 画面と進行ロジックはこのインターフェースだけを知る。実接続(WSS・音声入出力)は別途実装する。
 */

export type LiveMessage = { speaker: "interviewer" | "user"; text: string };

export type LiveConnectParams = {
  /** POST /api/sessions が返した Live プロキシの接続チケット */
  token: string;
  model: string;
  /** 面接官・自分の発話(文字起こし)を受け取る */
  onMessage: (message: LiveMessage) => void;
};

export interface LiveConnection {
  setMicEnabled(enabled: boolean): void;
  /** 面接官の発話を遮る */
  interrupt(): void;
  setPaused(paused: boolean): void;
  close(): void;
}

/** 面接官との接続がまだ使えない(実接続が未実装)。画面にはメッセージをそのまま出す。 */
export class LiveUnavailableError extends Error {
  constructor() {
    super("面接官との音声接続はまだ利用できません。");
    this.name = "LiveUnavailableError";
  }
}

export async function connectLive(params: LiveConnectParams): Promise<LiveConnection> {
  // モック有効時は、台本どおりに話す面接官でセッションの流れを確認できる
  if (process.env.NEXT_PUBLIC_API_MOCKING === "enabled") {
    const { connectMockLive } = await import("@/mocks/live");
    return connectMockLive(params);
  }
  throw new LiveUnavailableError();
}
