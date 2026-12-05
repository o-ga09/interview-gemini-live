import { ApiError } from "./api/client";
import type { CreateEvaluationRequest, TranscriptTurn } from "./api/types";

/**
 * 練習の終了処理(文字起こしの保存と評価の生成)の判断。保存は opt-in(仕様 §7)で、
 * オフのときは文字起こしを保存せず(turns: [] で終了だけ記録)、評価にはメモリ上の文字起こしを渡す。
 */

/** POST /api/sessions/{id}/transcript に送る turns。保存しない設定なら空。 */
export function turnsToSave(turns: TranscriptTurn[], saveTranscript: boolean): TranscriptTurn[] {
  return saveTranscript ? turns : [];
}

/** POST /api/sessions/{id}/evaluation の本文。保存済みの文字起こしがあるときは不要(undefined)。 */
export function evaluationBody(
  turns: TranscriptTurn[],
  saveTranscript: boolean,
): CreateEvaluationRequest | undefined {
  return saveTranscript ? undefined : { turns };
}

/** 評価の生成が済んでいた(409)ことは、失敗ではなく成功として扱う。 */
export function isAlreadyEvaluated(error: unknown): boolean {
  return error instanceof ApiError && error.code === "conflict";
}

/** 評価の生成に失敗したときの案内。保存していないと、あとから生成し直せない。 */
export function evaluationFailureNotice(saveTranscript: boolean): string {
  return saveTranscript
    ? "「評価せずに振り返りへ」を選んでも、振り返り画面からあとで生成できます。"
    : "文字起こしを保存していないため、「評価せずに振り返りへ」を選ぶと、この面接の評価は作れなくなります。";
}

/** 練習前に出す、文字起こしの扱いの説明。 */
export function transcriptNotice(saveTranscript: boolean): string {
  return saveTranscript
    ? "文字起こしと評価はこのアプリに保存されます(設定で変更できます)。"
    : "文字起こしは保存されません。評価の結果だけ保存されます(設定で変更できます)。";
}

/** 終了処理が呼ぶ API(テストでは差し替える)。 */
export type FinishApi = {
  saveTranscript: (
    id: string,
    input: { status: "completed" | "aborted"; endedAt: string; turns: TranscriptTurn[] },
  ) => Promise<unknown>;
  createEvaluation: (id: string, input?: CreateEvaluationRequest) => Promise<unknown>;
};

/** セッションを終了として記録する。保存しない設定なら turns は送らない(終了の記録だけ)。 */
export async function saveEndedSession(
  sessions: FinishApi,
  id: string,
  turns: TranscriptTurn[],
  endedAt: Date,
  saveTranscript: boolean,
): Promise<void> {
  await sessions.saveTranscript(id, {
    status: "completed",
    endedAt: endedAt.toISOString(),
    turns: turnsToSave(turns, saveTranscript),
  });
}

/**
 * 評価を生成する。成功(生成済みの 409 を含む)なら null、失敗なら画面に出すメッセージを返す。
 * 文字起こしが無ければ評価できないので何もしない(null)。
 */
export async function generateEvaluation(
  sessions: FinishApi,
  id: string,
  turns: TranscriptTurn[],
  saveTranscript: boolean,
  fallbackMessage = "評価を生成できませんでした。",
): Promise<string | null> {
  if (turns.length === 0) return null;
  try {
    await sessions.createEvaluation(id, evaluationBody(turns, saveTranscript));
    return null;
  } catch (e) {
    if (isAlreadyEvaluated(e)) return null;
    return e instanceof Error ? e.message : fallbackMessage;
  }
}
