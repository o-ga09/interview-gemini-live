import type { Usage, UsageStatus } from "./api/types";

/** 利用時間の表示用の値。上限が未設定のものは null。 */
export type UsageView = {
  usedMinutes: number;
  limitMinutes: number | null;
  sessionMaxMinutes: number | null;
  /** 0〜100(上限に対する使用率)。上限が未設定なら null */
  percent: number | null;
  status: UsageStatus;
  sessionCount: number;
};

function toMinutes(seconds: number | null): number | null {
  return seconds === null ? null : Math.round(seconds / 60);
}

/** GET /api/usage の結果を画面用に整える(秒 → 分、使用率)。 */
export function toUsageView(usage: Usage): UsageView {
  const limitMinutes = toMinutes(usage.limits.monthlyLimitSeconds);
  const percent =
    usage.limits.monthlyLimitSeconds && usage.limits.monthlyLimitSeconds > 0
      ? Math.min(100, Math.round((usage.totalSeconds / usage.limits.monthlyLimitSeconds) * 100))
      : null;
  return {
    usedMinutes: Math.round(usage.totalSeconds / 60),
    limitMinutes,
    sessionMaxMinutes: toMinutes(usage.limits.maxSessionSeconds),
    percent,
    status: usage.status,
    sessionCount: usage.sessionCount,
  };
}

/** 警告表示の文言。ok / unlimited は null(出さない)。超過しても練習は止めない(ADR-0015 の L1)。 */
export function usageNotice(view: UsageView): { title: string; body: string } | null {
  if (view.limitMinutes === null) return null;
  if (view.status === "exceeded") {
    return {
      title: "今月の利用時間の上限を超えました。",
      body: `上限(${view.limitMinutes} 分)を超えていますが、練習は続けられます。費用に気を付けてください。`,
    };
  }
  if (view.status === "warning") {
    return {
      title: "今月の利用時間が上限に近づいています。",
      body: `上限(${view.limitMinutes} 分)の ${view.percent ?? 0}% を使いました。`,
    };
  }
  return null;
}
