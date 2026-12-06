import type { LiveConnection, LiveConnectParams, LiveStatus } from "./live-client";
import { LiveError } from "./live-error";
import {
  type LiveServerEvent,
  buildAudioChunk,
  buildAudioStreamEnd,
  defaultLiveEndpoint,
  liveUrl,
  parseServerMessage,
} from "./protocol";
import { base64ToBytes, bytesToBase64, pcm16ToBytes } from "./pcm";

/** マイク入力と応答音声の再生。ブラウザ実装は browser-audio.ts、テストでは差し替える。 */
export interface AudioIO {
  /** マイクを開き、PCM 16bit 16kHz のチャンクを渡し続ける。拒否・不在なら LiveError。 */
  start(onChunk: (pcm: Int16Array) => void, onMicEnded: () => void): Promise<void>;
  /** 応答音声(PCM 16bit 24kHz のバイト列)を再生キューへ積む。 */
  play(pcm: Uint8Array): void;
  /** 再生キューを空にする(割り込み)。 */
  clearPlayback(): void;
  setMicEnabled(enabled: boolean): void;
  /** 再生を止める/進める。 */
  setPaused(paused: boolean): void;
  /** 録音を止めて、録音した音声を返す(録音していない・できないなら null)。省略可(録音に対応しない実装) */
  stopRecording?(): Promise<Blob | null>;
  close(): void;
}

export type SocketLike = Pick<
  WebSocket,
  "send" | "close" | "readyState" | "onopen" | "onmessage" | "onclose" | "onerror"
>;

export type LiveSessionDeps = {
  audio: AudioIO;
  /** WebSocket を作る(テストでは偽物を返す)。 */
  createSocket: (url: string) => SocketLike;
  /** 再接続の待ち時間(ms)。これを使い切ると接続エラー。 */
  retryDelaysMs?: ReadonlyArray<number>;
  /** 接続がこの時間つながり続けたら、再試行の回数を最初に戻す(すぐ切れる接続で無限に再接続しないため)。 */
  stableAfterMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  /** 診断ログの出力先(省略時は console.warn)。切断コードなど、接続失敗の原因を残す。 */
  log?: (message: string, fields: Record<string, unknown>) => void;
};

export const DEFAULT_RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000];

const STABLE_AFTER_MS = 10_000;
const OPEN = 1;
const NORMAL_CLOSURE = 1000;

/**
 * 面接官(Live API)との 1 つのセッション。WebSocket が約 10 分で切れても、
 * sessionResumption のハンドルで同じ会話を再開する(GoAway・切断のどちらでも)。
 */
export class LiveSession implements LiveConnection {
  private ws: SocketLike | null = null;
  /** GoAway で新しい接続に切り替えている間の、古い接続(切り替えが済むまで応答を受け取り続ける) */
  private draining: SocketLike | null = null;
  private ready = false;
  private closed = false;
  private micEnabled = true;
  private paused = false;
  /** 面接官の発話を遮った後、次のターンまで届く音声を捨てる */
  private suppressAudio = false;
  /** 面接官が話している(音声や文字起こしを受け取り、ターンがまだ終わっていない) */
  private interviewerSpeaking = false;
  private handle: string | null = null;
  private attempt = 0;
  /** 接続が安定して続いたら再試行の回数を戻すためのタイマー */
  private stableTimer: unknown = null;
  private retryTimer: unknown = null;
  private firstConnect: { resolve: () => void; reject: (e: LiveError) => void } | null = null;

  constructor(
    private readonly params: LiveConnectParams,
    private readonly deps: LiveSessionDeps,
  ) {}

  /** マイクを開いて接続し、setup が完了したら解決する。失敗は LiveError。 */
  async start(): Promise<void> {
    await this.deps.audio.start(
      (pcm) => this.sendMic(pcm),
      () => this.onMicEnded(),
    );
    try {
      await new Promise<void>((resolve, reject) => {
        this.firstConnect = { resolve, reject };
        this.open();
      });
    } catch (e) {
      this.close();
      throw e;
    }
  }

  setMicEnabled(enabled: boolean): void {
    this.micEnabled = enabled;
    this.deps.audio.setMicEnabled(enabled);
    // マイクを切ったとき、溜まった音声をサーバーに確定させる
    if (!enabled && this.canSend()) this.ws?.send(buildAudioStreamEnd());
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.deps.audio.setPaused(paused);
    if (paused && this.canSend() && this.micEnabled) this.ws?.send(buildAudioStreamEnd());
  }

  interrupt(): void {
    this.deps.audio.clearPlayback();
    // 面接官が話していないときに遮っても、次の発話を捨てない
    if (this.interviewerSpeaking) this.suppressAudio = true;
  }

  /** 録音を止めて、録音した音声を返す。close() の前に呼ぶ。 */
  async stopRecording(): Promise<Blob | null> {
    return (await this.deps.audio.stopRecording?.()) ?? null;
  }

  /** 接続エラーからの再試行(待ち時間を最初からやり直す)。 */
  retry(): void {
    if (this.closed) return;
    this.attempt = 0;
    this.clearRetryTimer();
    this.params.onStatus?.({ phase: "reconnecting" });
    this.open();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearRetryTimer();
    this.clearStableTimer();
    this.detach(this.draining)?.close(NORMAL_CLOSURE, "client closed");
    this.detach(this.ws)?.close(NORMAL_CLOSURE, "client closed");
    this.ws = this.draining = null;
    this.deps.audio.close();
  }

  // ---- 接続 ----

  private open(): void {
    this.ready = false;
    const url = liveUrl(
      this.params.ticket,
      this.handle,
      this.params.endpoint ?? defaultLiveEndpoint(globalThis.location),
    );
    let ws: SocketLike;
    try {
      ws = this.deps.createSocket(url);
    } catch {
      this.onLost();
      return;
    }
    const old = this.ws;
    this.ws = ws;
    this.draining = old;
    // 古い接続は新しい接続を張ったあとに閉じる(GoAway の切り替えで会話を途切れさせない)
    // setup はプロキシがサーバー内で送る。クライアントは setupComplete を待つだけ。
    ws.onmessage = (e) => void this.onMessage(ws, e);
    // 接続に失敗すると、ブラウザは error のあとに close も出すが、Node(テスト)の WebSocket は error だけのことがある。
    // どちらが先でも 1 回だけ「切れた」として扱う。
    let lost = false;
    let opened = false;
    const lose = (type: "error" | "close", e?: Event) => {
      if (lost || this.ws !== ws) return;
      lost = true;
      const code = e && "code" in e && typeof e.code === "number" ? e.code : undefined;
      const reason =
        e && "reason" in e && typeof e.reason === "string" ? e.reason.slice(0, 200) : "";
      this.report("live socket lost", {
        type,
        code,
        reason,
        opened,
        ready: this.ready,
        firstConnect: this.firstConnect !== null,
      });
      this.onLost(code === undefined ? undefined : `切断コード ${code}`);
    };
    ws.onopen = () => {
      opened = true;
    };
    ws.onerror = (e) => lose("error", e);
    ws.onclose = (e) => lose("close", e);
  }

  private report(message: string, fields: Record<string, unknown>): void {
    (this.deps.log ?? ((m, f) => console.warn(`[live] ${m}`, f)))(message, fields);
  }

  private async onMessage(ws: SocketLike, e: MessageEvent): Promise<void> {
    if (this.ws !== ws && this.draining !== ws) return;
    let parsed: unknown;
    try {
      const text = typeof e.data === "string" ? e.data : await blobText(e.data);
      parsed = JSON.parse(text);
    } catch {
      return; // 解釈できないメッセージは無視する
    }
    if ((this.ws !== ws && this.draining !== ws) || this.closed) return;
    for (const event of parseServerMessage(parsed)) {
      this.onEvent(event);
    }
  }

  private onEvent(event: LiveServerEvent): void {
    switch (event.type) {
      case "setupComplete":
        this.ready = true;
        this.scheduleStable();
        if (this.draining) this.detach(this.draining)?.close(NORMAL_CLOSURE, "switched");
        this.draining = null;
        this.params.onStatus?.({ phase: "live" });
        this.firstConnect?.resolve();
        this.firstConnect = null;
        break;
      case "audio":
        this.interviewerSpeaking = true;
        if (!this.suppressAudio) this.deps.audio.play(base64ToBytes(event.base64));
        break;
      case "inputTranscript":
        this.params.onTranscript({ speaker: "user", text: event.text, kind: "chunk" });
        break;
      case "outputTranscript":
        this.interviewerSpeaking = true;
        if (!this.suppressAudio) {
          this.params.onTranscript({ speaker: "interviewer", text: event.text, kind: "chunk" });
        }
        break;
      case "interrupted":
        this.deps.audio.clearPlayback();
        this.suppressAudio = false;
        this.interviewerSpeaking = false;
        this.params.onTranscript({ speaker: "interviewer", text: "", kind: "turn-end" });
        break;
      case "turnComplete":
        this.suppressAudio = false;
        this.interviewerSpeaking = false;
        this.params.onTranscript({ speaker: "interviewer", text: "", kind: "turn-end" });
        break;
      case "generationComplete":
        break;
      case "resumption":
        if (event.handle) this.handle = event.handle;
        break;
      case "goAway":
        // もうすぐ切れる。ハンドルで新しい接続を張り、つながったら古い方を閉じる
        this.params.onStatus?.({ phase: "reconnecting" });
        this.open();
        break;
    }
  }

  /** マイクが外れた(トラックが終了した)。会話は続けられないので、接続エラーにする。 */
  private onMicEnded(): void {
    if (this.closed) return;
    this.params.onStatus?.({ phase: "error", error: new LiveError("mic-unavailable") });
  }

  /** 予期しない切断・接続失敗。ハンドルがあれば待ち時間を置いて再開を試みる。 */
  private onLost(detail?: string): void {
    if (this.closed) return;
    this.ready = false;
    this.clearStableTimer();
    const delay = (this.deps.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS)[this.attempt];
    // 最初の接続が確立する前の失敗は再試行せず、そのまま開始失敗にする
    if (this.firstConnect) {
      this.firstConnect.reject(new LiveError("connect-failed", false, detail));
      this.firstConnect = null;
      return;
    }
    if (!this.handle || delay === undefined) {
      this.params.onStatus?.({
        phase: "error",
        error: new LiveError("disconnected", this.handle !== null, detail),
      });
      return;
    }
    this.attempt++;
    this.params.onStatus?.({ phase: "reconnecting" });
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = null;
      if (!this.closed) this.open();
    }, delay);
  }

  private scheduleStable(): void {
    this.clearStableTimer();
    this.stableTimer = this.setTimer(() => {
      this.stableTimer = null;
      this.attempt = 0;
    }, this.deps.stableAfterMs ?? STABLE_AFTER_MS);
  }

  private clearStableTimer(): void {
    if (this.stableTimer === null) return;
    this.clearTimer(this.stableTimer);
    this.stableTimer = null;
  }

  private setTimer(fn: () => void, ms: number): unknown {
    return (this.deps.setTimer ?? ((f, m) => setTimeout(f, m)))(fn, ms);
  }

  private clearTimer(id: unknown): void {
    (this.deps.clearTimer ?? ((i) => clearTimeout(i as ReturnType<typeof setTimeout>)))(id);
  }

  private clearRetryTimer(): void {
    if (this.retryTimer === null) return;
    this.clearTimer(this.retryTimer);
    this.retryTimer = null;
  }

  /** ハンドラを外して接続を返す(閉じたことによる再接続処理を起こさない)。 */
  private detach(ws: SocketLike | null): SocketLike | null {
    if (!ws) return null;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    return ws;
  }

  // ---- マイク ----

  private canSend(): boolean {
    return this.ready && this.ws !== null && this.ws.readyState === OPEN;
  }

  private sendMic(pcm: Int16Array): void {
    if (!this.micEnabled || this.paused || !this.canSend()) return;
    this.ws?.send(buildAudioChunk(bytesToBase64(pcm16ToBytes(pcm))));
  }
}

async function blobText(data: unknown): Promise<string> {
  if (data instanceof Blob) return data.text();
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  throw new Error("unsupported frame");
}

export type { LiveStatus };
