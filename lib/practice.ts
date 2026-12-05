import type { ProfileScope, TranscriptTurn } from "./api/types";
import type { TranscriptMessage } from "./session-view";

/** マイクレベル(0〜1)から、点灯するバーの本数を求める。範囲外は丸める。 */
export function litBarCount(level: number, bars: number): number {
  const clamped = Math.min(1, Math.max(0, level));
  return Math.round(clamped * bars);
}

/** 残り秒数を読み上げ用の文言にする(例: 750 → "12 分 30 秒")。 */
export function formatSpokenDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

// ---- 面接官に伝えるプロフィール ----

export type ShareId = "target" | "career" | "selfPr";

export const SHARE_OPTIONS: ReadonlyArray<{
  id: ShareId;
  label: string;
  scopes: ReadonlyArray<ProfileScope>;
}> = [
  { id: "target", label: "志望先・応募職種", scopes: ["target"] },
  { id: "career", label: "職歴・スキル", scopes: ["workHistory", "skills", "education"] },
  { id: "selfPr", label: "自己 PR", scopes: ["selfPr"] },
];

export const DEFAULT_SHARE: Record<ShareId, boolean> = {
  target: true,
  career: true,
  selfPr: false,
};

/** チェックされた項目を API の profileScope にする。全部外せば空配列(プロフィールを使わない)。 */
export function scopesFromShare(share: Record<ShareId, boolean>): ProfileScope[] {
  return SHARE_OPTIONS.filter((o) => share[o.id]).flatMap((o) => o.scopes);
}

// ---- 進行 ----

export function remainingSeconds(totalSeconds: number, elapsedSeconds: number): number {
  return Math.max(0, totalSeconds - elapsedSeconds);
}

/** 経過の割合(0〜100)。 */
export function progressPercent(totalSeconds: number, elapsedSeconds: number): number {
  if (totalSeconds <= 0) return 100;
  return Math.min(100, Math.max(0, (elapsedSeconds / totalSeconds) * 100));
}

/** 面接官の発話数から「質問 n / m」の n を求める(最低 1、総数を超えない)。 */
export function currentQuestion(messages: ReadonlyArray<TranscriptMessage>, total: number): number {
  const asked = messages.filter((m) => m.speaker === "interviewer").length;
  return Math.min(Math.max(asked, 1), Math.max(total, 1));
}

/** 面接官の最新の発話(字幕に出す)。無ければ undefined。 */
export function latestInterviewerText(
  messages: ReadonlyArray<TranscriptMessage>,
): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].speaker === "interviewer") return messages[i].text;
  }
  return undefined;
}

/** 画面の吹き出しを API の文字起こしにする。発話時刻は開始時刻 + 受信時の経過秒。 */
export function toTurns(
  messages: ReadonlyArray<TranscriptMessage & { atSeconds: number }>,
  startedAt: Date,
): TranscriptTurn[] {
  return messages.map((m, seq) => ({
    seq,
    speaker: m.speaker === "interviewer" ? "interviewer" : "candidate",
    text: m.text,
    spokenAt: new Date(startedAt.getTime() + m.atSeconds * 1000).toISOString(),
  }));
}

/** 面接官ステージの状態表示。 */
export function interviewerStatus(
  messages: ReadonlyArray<TranscriptMessage>,
  paused: boolean,
): string {
  if (paused) return "一時停止中";
  const last = messages[messages.length - 1];
  return last?.speaker === "interviewer" ? "話しています…" : "聞いています…";
}

/** マイクの時間領域データ(0〜255、無音は 128)から入力レベル(0〜1)を求める。 */
export function rmsLevel(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = (samples[i] - 128) / 128;
    sum += v * v;
  }
  // 話し声は RMS が小さいため、メーターで見やすいよう持ち上げる
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}
