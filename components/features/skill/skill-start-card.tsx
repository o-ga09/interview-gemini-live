import type { ButtonHTMLAttributes } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

export type SkillStartCardProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "type"
> & {
  type: string;
  name: string;
  description: string;
  minutes: number;
};

/** ホーム画面の「この面接官で開始」カード。押すとすぐ練習の準備に進む。 */
export function SkillStartCard({
  type,
  name,
  description,
  minutes,
  className,
  ...props
}: SkillStartCardProps) {
  return (
    <button
      type="button"
      className={cn(
        "flex w-full flex-col gap-2.5 rounded-2xl border border-main-200 bg-sheet-bg p-5 text-left text-main-body",
        "transition-[border-color,box-shadow] duration-150 ease-in-out hover:border-main-400 hover:shadow-sm",
        className,
      )}
      {...props}
    >
      <Badge tone="violet" className="self-start">
        {type}
      </Badge>
      <span className="text-[1.0625rem] font-bold">{name}</span>
      <span className="text-sm text-main-body-lighter">{description}</span>
      <span className="text-[0.8125rem] font-bold text-primary-ink">
        約 {minutes} 分 ・ この面接官で開始
      </span>
    </button>
  );
}
