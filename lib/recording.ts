/** 練習音声の録音(F-12)。ブラウザの MediaRecorder が作る形式と、保存・アップロードの手順。 */

/** サーバーが受け付ける形式(docs/api/openapi.yaml の CreateRecordingRequest)。 */
export type RecordingContentType = "audio/webm" | "audio/mp4" | "audio/ogg";

/** MediaRecorder に試させる形式(優先順)。Chrome / Firefox は webm・ogg、Safari は mp4。 */
const CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
] as const;

/** ブラウザが録音できる形式を選ぶ。どれも使えなければ null(録音しない)。 */
export function pickRecordingType(isSupported: (mime: string) => boolean): string | null {
  return CANDIDATES.find((m) => isSupported(m)) ?? null;
}

/** 「audio/webm;codecs=opus」を、サーバーが受け付ける形式にする。未知の形式は null。 */
export function toContentType(mime: string): RecordingContentType | null {
  const base = mime.split(";")[0].trim().toLowerCase();
  return base === "audio/webm" || base === "audio/mp4" || base === "audio/ogg" ? base : null;
}

/** 録音の保存に使う API(テストでは差し替える)。 */
export type RecordingApi = {
  create: (sessionId: string, contentType: RecordingContentType) => Promise<{ uploadUrl: string }>;
  complete: (sessionId: string) => Promise<void>;
};

/**
 * 録音を R2 に保存する: 保存の開始(アップロード URL を受け取る)→ ブラウザから直接 PUT → 完了を知らせる。
 * 音声はサーバーを経由しない。空の録音・未知の形式は何もしない(false)。失敗は例外。
 */
export async function saveRecording(
  api: RecordingApi,
  sessionId: string,
  blob: Blob,
  put: typeof fetch = fetch,
): Promise<boolean> {
  const contentType = toContentType(blob.type);
  if (!contentType || blob.size === 0) return false;
  const { uploadUrl } = await api.create(sessionId, contentType);
  const res = await put(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: blob,
  });
  if (!res.ok) throw new Error("録音をアップロードできませんでした。");
  await api.complete(sessionId);
  return true;
}
