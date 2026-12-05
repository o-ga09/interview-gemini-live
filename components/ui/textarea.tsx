import type { TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        // Input と同じ境界(main-500)・プレースホルダ。縦方向のみリサイズ可
        "w-full resize-y rounded-input border border-main-500 bg-main-bg px-3 py-2.5 text-base text-main-body",
        "placeholder:text-placeholder transition-colors duration-150 ease-in-out",
        "focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50",
        "aria-[invalid=true]:border-danger",
        className,
      )}
      {...props}
    />
  );
}
