import type { SelectHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** ネイティブ <select>。選択肢は <option> を子に渡す(キーボード・スクリーンリーダー対応をブラウザに任せる)。 */
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-11 w-full rounded-input border border-main-500 bg-main-bg px-2.5 text-base text-main-body",
        "transition-colors duration-150 ease-in-out",
        "focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50",
        "aria-[invalid=true]:border-danger",
        className,
      )}
      {...props}
    />
  );
}
