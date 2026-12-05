/**
 * Gemini Live API(WebSocket)のメッセージの組み立てと解析。副作用は持たない。
 * 仕様: https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket
 * エフェメラルトークンでは BidiGenerateContentConstrained に access_token で接続する(ADR-0005)。
 */

export const LIVE_ENDPOINT =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

/** マイク入力は PCM 16bit 16kHz、応答音声は PCM 16bit 24kHz。 */
export const INPUT_SAMPLE_RATE = 16000;
export const OUTPUT_SAMPLE_RATE = 24000;
export const INPUT_MIME_TYPE = `audio/pcm;rate=${INPUT_SAMPLE_RATE}`;

export function liveUrl(token: string, endpoint: string = LIVE_ENDPOINT): string {
  const url = new URL(endpoint);
  url.searchParams.set("access_token", token);
  return url.toString();
}

/**
 * 最初に送る setup。システムインストラクション・声・文字起こし設定はトークンに固定済み(ADR-0005)なので、
 * クライアントは再接続・長時間化のための設定(sessionResumption / contextWindowCompression)だけを渡す。
 * handle があれば、直前のセッションの続きとして再開する。
 */
export function buildSetup(model: string, handle?: string | null): string {
  return JSON.stringify({
    setup: {
      model: model.startsWith("models/") ? model : `models/${model}`,
      sessionResumption: handle ? { handle } : {},
      contextWindowCompression: { slidingWindow: {} },
    },
  });
}

export function buildAudioChunk(base64: string): string {
  return JSON.stringify({ realtimeInput: { audio: { data: base64, mimeType: INPUT_MIME_TYPE } } });
}

/** マイクを切ったとき、サーバーに溜まっている音声を確定させる。 */
export function buildAudioStreamEnd(): string {
  return JSON.stringify({ realtimeInput: { audioStreamEnd: true } });
}

export type LiveServerEvent =
  | { type: "setupComplete" }
  | { type: "audio"; base64: string }
  | { type: "inputTranscript"; text: string }
  | { type: "outputTranscript"; text: string }
  | { type: "interrupted" }
  | { type: "generationComplete" }
  | { type: "turnComplete" }
  | { type: "goAway"; timeLeftMs: number | null }
  | { type: "resumption"; handle: string | null };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** "50s" / "1.5s" のような duration 文字列をミリ秒にする。読めなければ null。 */
export function parseDurationMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d+(?:\.\d+)?)s$/.exec(value);
  return m ? Math.round(Number(m[1]) * 1000) : null;
}

/**
 * サーバーメッセージ 1 通(JSON をパース済みのもの)を、アプリが使うイベント列にする。
 * 1 通に複数の情報が入りうる(音声と文字起こしなど)ため配列で返す。未知のメッセージは無視する。
 */
export function parseServerMessage(raw: unknown): LiveServerEvent[] {
  if (!isObj(raw)) return [];
  const events: LiveServerEvent[] = [];

  if ("setupComplete" in raw) events.push({ type: "setupComplete" });

  const content = raw.serverContent;
  if (isObj(content)) {
    const turn = content.modelTurn;
    if (isObj(turn) && Array.isArray(turn.parts)) {
      for (const part of turn.parts) {
        const inline = isObj(part) ? part.inlineData : undefined;
        if (isObj(inline) && typeof inline.data === "string" && inline.data !== "") {
          events.push({ type: "audio", base64: inline.data });
        }
      }
    }
    const input = content.inputTranscription;
    if (isObj(input) && typeof input.text === "string" && input.text !== "") {
      events.push({ type: "inputTranscript", text: input.text });
    }
    const output = content.outputTranscription;
    if (isObj(output) && typeof output.text === "string" && output.text !== "") {
      events.push({ type: "outputTranscript", text: output.text });
    }
    if (content.interrupted === true) events.push({ type: "interrupted" });
    if (content.generationComplete === true) events.push({ type: "generationComplete" });
    if (content.turnComplete === true) events.push({ type: "turnComplete" });
  }

  if (isObj(raw.goAway)) {
    events.push({ type: "goAway", timeLeftMs: parseDurationMs(raw.goAway.timeLeft) });
  }

  const update = raw.sessionResumptionUpdate;
  if (isObj(update)) {
    const resumable = update.resumable === true;
    const handle =
      typeof update.newHandle === "string" && update.newHandle !== "" ? update.newHandle : null;
    // 再開できない時点(生成中など)のハンドルは使わない
    events.push({ type: "resumption", handle: resumable ? handle : null });
  }

  return events;
}
