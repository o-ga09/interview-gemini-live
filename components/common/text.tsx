import type { ElementType, HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const tones = {
  default: "",
  muted: "text-main-body-lighter",
  danger: "text-danger",
  success: "text-success",
} as const;

const sizes = { xs: "text-xs", sm: "text-sm", md: "text-base", lg: "text-lg" } as const;

export type TextProps = HTMLAttributes<HTMLElement> & {
  as?: ElementType;
  tone?: keyof typeof tones;
  size?: keyof typeof sizes;
  bold?: boolean;
};

/** 本文テキスト。色・大きさ・太さは props で切り替える(画面側でクラスを書かない)。 */
export function Text({
  as: Tag = "p",
  tone = "default",
  size = "md",
  bold = false,
  className,
  ...props
}: TextProps) {
  return (
    <Tag className={cn(sizes[size], tones[tone], bold && "font-bold", className)} {...props} />
  );
}

/** 補助的な小見出し(例: 「標準スキル」「自作スキル」)。 */
export function SubHeading({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-sm font-bold text-main-body-lighter", className)} {...props} />;
}
