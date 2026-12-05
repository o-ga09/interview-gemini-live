/**
 * 面接官(Live API)との WebSocket のメッセージの組み立てと解析。副作用は持たない。
 * ブラウザは Gemini に直接つながず、自前のプロキシ(app/api/live/route.ts)に接続チケットでつなぐ(ADR-0005)。
 * setup(モデル・システムインストラクション・声・文字起こし・再開・圧縮)はプロキシがサーバー内で送るため、
 * クライアントは setup を送らない(送ってもプロキシが捨てる)。サーバーのメッセージ形式は Live API のもの。
 * 仕様: https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket
 */

/** プロキシのパス。 */
export const LIVE_PROXY_PATH = "/api/live";

/** マイク入力は PCM 16bit 16kHz、応答音声は PCM 16bit 24kHz。 */
export const INPUT_SAMPLE_RATE = 16000;
export const OUTPUT_SAMPLE_RATE = 24000;
export const INPUT_MIME_TYPE = `audio/pcm;rate=${INPUT_SAMPLE_RATE}`;

/** 同じオリジンのプロキシの WebSocket URL(https なら wss、http なら ws)。 */
export function defaultLiveEndpoint(location: Pick<Location, "protocol" | "host">): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}${LIVE_PROXY_PATH}`;
}

/**
 * プロキシへの接続 URL。ticket は POST /api/sessions の token、resumeHandle は再接続で会話を続けるためのハンドル
 * (プロキシが setup の sessionResumption に載せる)。
 */
export function liveUrl(ticket: string, resumeHandle: string | null, endpoint: string): string {
  const url = new URL(endpoint);
  url.searchParams.set("ticket", ticket);
  if (resumeHandle) url.searchParams.set("resume", resumeHandle);
  return url.toString();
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
