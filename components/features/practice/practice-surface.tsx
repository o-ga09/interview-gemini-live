import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * 練習(面接)画面の地。常にダークテーマで描く(画面設計 S-5)。
 * data-theme="dark" を付けた範囲だけトークンがダーク値に切り替わるため、中の部品は通常のトークンで書ける。
 */
export function PracticeSurface({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-theme="dark"
      className={cn("flex min-h-screen flex-col bg-main-bg text-main-body", className)}
      {...props}
    />
  );
}
