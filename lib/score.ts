/** 評価点の満点。 */
export const SCORE_MAX = 5;

/** 評価点を 0〜100(%)の比率にする。範囲外は丸める。バーの幅に使う。 */
export function scoreRatio(score: number, max: number = SCORE_MAX): number {
  if (max <= 0) return 0;
  return Math.min(100, Math.max(0, (score / max) * 100));
}

/** 評価点を小数第 1 位で表示する(例: 4 → "4.0")。 */
export function formatScore(score: number): string {
  return score.toFixed(1);
}
