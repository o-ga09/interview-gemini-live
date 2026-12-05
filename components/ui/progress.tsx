import { cn } from "@/lib/cn";

export type ProgressTone = "primary" | "teal" | "coral" | "light";

const fills: Record<ProgressTone, string> = {
  primary: "bg-primary",
  teal: "bg-teal",
  coral: "bg-coral",
  // ダーク面(面接中ヘッダ)の進捗用
  light: "bg-primary-ink",
};

export type ProgressProps = {
  /** 0〜100(%)。範囲外は丸める */
  value: number;
  tone?: ProgressTone;
  /** 指定すると進捗バーとして読み上げる。隣に数値が表示されている場合は省略(装飾扱い) */
  label?: string;
  className?: string;
};

export function Progress({ value, tone = "primary", label, className }: ProgressProps) {
  const pct = Math.min(100, Math.max(0, value));
  const a11y = label
    ? {
        role: "progressbar",
        "aria-label": label,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.round(pct),
      }
    : { "aria-hidden": true };
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded bg-main-100", className)} {...a11y}>
      <div className={cn("h-full rounded", fills[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}
