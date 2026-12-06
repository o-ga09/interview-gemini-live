/**
 * 面接官(Gemini Live API)との接続の境界。
 * 画面と進行ロジックはこのインターフェースだけを知る。実接続は live-session.ts(WebSocket)と
 * browser-audio.ts(AudioWorklet)が担い、モック有効時だけ台本どおりに話す面接官に差し替わる。
 */
import { LiveError } from "./live-error";

/**
 * 文字起こしのイベント。
 * - message: 1 つの発話がまとまって届いた(台本のモック)
 * - chunk: 発話の断片(Live API の文字起こしは断片で届く)
 * - turn-end: ターンの区切り(面接官の応答の終わり・割り込み)
 */
export type LiveTranscriptEvent = {
  speaker: "interviewer" | "user";
  text: string;
  kind?: "message" | "chunk" | "turn-end";
};

/** 接続の状態の通知。error の canRetry が true なら connection.retry() で会話を続けられる。 */
export type LiveStatus =
  | { phase: "live" }
  | { phase: "reconnecting" }
  | { phase: "error"; error: LiveError };

export type LiveConnectParams = {
  /** POST /api/sessions が返した Live プロキシの接続チケット */
  ticket: string;
  /** 面接官・自分の発話(文字起こし)を受け取る */
  onTranscript: (event: LiveTranscriptEvent) => void;
  /** 接続中の状態の変化(再接続・切断)を受け取る */
  onStatus?: (status: LiveStatus) => void;
  /** 面接中の音声(あなたと面接官)を録音する(F-12)。録音は stopRecording() で受け取る */
  record?: boolean;
  /** WebSocket の接続先(テスト用のモックサーバーなど)。省略時は同じオリジンのプロキシ(/api/live) */
  endpoint?: string;
};

export interface LiveConnection {
  setMicEnabled(enabled: boolean): void;
  /** 面接官の発話を遮る */
  interrupt(): void;
  setPaused(paused: boolean): void;
  /** 録音を止めて、録音した音声を返す(録音していない・録音できないブラウザなら null)。close() の前に呼ぶ */
  stopRecording(): Promise<Blob | null>;
  /** 接続エラー(再開できる状態)からの再試行 */
  retry(): void;
  close(): void;
}

export { LiveError };

/** NEXT_PUBLIC_LIVE_ENDPOINT: テスト用の Live サーバー(mocks/live-server.ts)など、接続先の上書き。 */
const endpointOverride = process.env.NEXT_PUBLIC_LIVE_ENDPOINT || undefined;

export async function connectLive(params: LiveConnectParams): Promise<LiveConnection> {
  // API モック有効時は、台本どおりに話す面接官でセッションの流れを確認できる(接続先の上書きが無いとき)
  if (process.env.NEXT_PUBLIC_API_MOCKING === "enabled" && !endpointOverride) {
    const { connectMockLive } = await import("@/mocks/live");
    return connectMockLive(params);
  }
  const [{ LiveSession }, { createBrowserAudio }] = await Promise.all([
    import("./live-session"),
    import("./browser-audio"),
  ]);
  const session = new LiveSession(
    { ...params, endpoint: params.endpoint ?? endpointOverride },
    {
      audio: createBrowserAudio({ record: params.record }),
      createSocket: (url) => new WebSocket(url),
    },
  );
  await session.start();
  return session;
}
