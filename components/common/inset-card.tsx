import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** カードの中の入れ子の箱(例: 職歴 1 件分の入力欄)。 */
export function InsetCard({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border border-main-200 bg-main-25 p-4",
        className,
      )}
      {...props}
    />
  );
}
