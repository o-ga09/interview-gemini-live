import type { ButtonHTMLAttributes } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

export type SkillCardProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "type"> & {
  /** 面接官タイプ(例: 人事担当) */
  type: string;
  name: string;
  description: string;
  minutes: number;
  /** 選択中。aria-pressed と枠の太さで示す(色だけに頼らない) */
  selected?: boolean;
};

/** スキル選択画面の一覧カード。押すと選択状態になる。 */
export function SkillCard({
  type,
  name,
  description,
  minutes,
  selected = false,
  className,
  ...props
}: SkillCardProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "flex w-full flex-col gap-2 rounded-2xl px-5 py-4.5 text-left text-main-body",
        "transition-colors duration-150 ease-in-out",
        selected
          ? "border-2 border-primary bg-primary-bg"
          : "border border-main-200 bg-sheet-bg hover:border-main-400",
        className,
      )}
      {...props}
    >
      <span className="flex flex-wrap items-center gap-2">
        <Badge tone="violet">{type}</Badge>
        <span className="text-[0.8125rem] text-main-body-lighter">約 {minutes} 分</span>
      </span>
      <span className="text-[1.0625rem] font-bold">{name}</span>
      <span className="text-sm text-main-body-lighter">{description}</span>
    </button>
  );
}
