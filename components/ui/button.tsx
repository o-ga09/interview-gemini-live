import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary:
    "bg-primary text-primary-text border-transparent hover:bg-primary-dark active:bg-primary-darker",
  secondary: "bg-transparent text-main-body border-main-300 hover:border-main-400 hover:bg-main-75",
  ghost: "bg-transparent text-primary-ink border-transparent hover:bg-primary-bg",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[0.8125rem]",
  md: "h-10 px-5 text-sm",
  lg: "h-12 px-7 text-base",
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
