import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type BadgeTone =
  | "neutral"
  | "primary"
  | "teal"
  | "coral"
  | "violet"
  | "amber"
  | "success"
  | "danger";

// 淡い地(*-bg)+ その上の文字用(*-dark / primary-ink)。彩色そのものは文字色にしない
const tones: Record<BadgeTone, string> = {
  neutral: "bg-main-100 text-main-900",
  primary: "bg-primary-bg text-primary-ink",
  teal: "bg-teal-bg text-teal-dark",
  coral: "bg-coral-bg text-coral-dark",
  violet: "bg-violet-bg text-violet-dark",
  amber: "bg-amber-bg text-amber-dark",
  success: "bg-success-bg text-success",
  danger: "bg-danger-bg text-danger",
};

export function Badge({
  tone = "neutral",
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-3 py-0.5 text-xs font-bold",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
