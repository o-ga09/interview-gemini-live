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
