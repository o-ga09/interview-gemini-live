import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        // 境界は main-500(3:1 以上)、プレースホルダは 4.5:1 以上
        "h-10 w-full rounded-input border border-main-500 bg-main-bg px-3 text-sm text-main-body",
        "placeholder:text-placeholder transition-colors duration-150 ease-in-out",
        "focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50",
        "aria-[invalid=true]:border-danger",
        className,
      )}
      {...props}
    />
  );
}
