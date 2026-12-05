import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "danger-outline";
type Size = "sm" | "md" | "lg" | "xl";

const variants: Record<Variant, string> = {
  primary:
    "bg-primary text-primary-text border-transparent hover:bg-primary-dark active:bg-primary-darker",
  secondary: "bg-transparent text-main-body border-main-300 hover:border-main-400 hover:bg-main-75",
  ghost: "bg-transparent text-primary-ink border-transparent hover:bg-primary-bg",
  // 破壊的操作。塗り(最終確認・面接終了)と枠のみ(削除の入口)
  danger: "bg-danger text-white border-transparent hover:opacity-90",
  "danger-outline": "bg-transparent text-danger border-danger hover:bg-danger-bg",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[0.8125rem]",
  // 画面設計に合わせ、md は 44px(タッチ領域)、lg は主要 CTA、xl は面接中の操作ボタン
  md: "h-11 px-5 text-sm",
  lg: "h-12 px-7 text-base",
  xl: "h-13 px-6 text-base",
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
};

export function Button({
  variant = "primary",
  size = "md",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        // ピル形・ボーダー 1.5px・押下で scale(0.95)
        "inline-flex items-center justify-center gap-2 rounded-full border-[1.5px] font-bold",
        "transition-[background-color,border-color,transform] duration-150 ease-in-out active:scale-95 motion-reduce:active:scale-100 active:duration-200 active:ease-out",
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}
