import type { LiveStatus } from "./live/live-client";

/**
 * 練習(S-5)の状態。準備中 → 接続中 → 面接中 ⇄ 再接続中 → 終了処理中 → 完了 / エラー。
 * エラー(接続が切れた)でも、それまでの文字起こしは「終了して保存」で残せる。
 */
export type PracticePhase =
  | "ready"
  | "connecting"
  | "live"
  | "reconnecting"
  | "ending"
  | "done"
  | "error";

/** 面接の最中(面接画面を出す)状態。 */
export function inInterview(phase: PracticePhase): boolean {
  return phase !== "ready" && phase !== "connecting";
}

/** 終了(文字起こしの保存)を始められる状態。 */
export function canEnd(phase: PracticePhase): boolean {
  return phase === "live" || phase === "reconnecting" || phase === "error";
}

/** 経過時間が進む状態(再接続中や一時停止中の時間は面接時間に数えない)。 */
export function clockRunning(phase: PracticePhase, paused: boolean): boolean {
  return phase === "live" && !paused;
}

/** 面接官との接続の状態の通知を、画面の状態に反映する。面接中以外(開始前・終了処理中)では無視する。 */
export function phaseOnStatus(current: PracticePhase, status: LiveStatus): PracticePhase {
  if (current !== "live" && current !== "reconnecting" && current !== "error") return current;
  switch (status.phase) {
    case "live":
      return "live";
    case "reconnecting":
      return "reconnecting";
    case "error":
      return "error";
  }
}
