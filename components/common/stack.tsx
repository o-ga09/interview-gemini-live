import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type Gap = "xs" | "sm" | "md" | "lg" | "xl";

const gaps: Record<Gap, string> = {
  xs: "gap-1.5",
  sm: "gap-2.5",
  md: "gap-4",
  lg: "gap-6",
  xl: "gap-7",
};

/** 縦並び。画面側で flex / gap のクラスを書かないためのレイアウト部品。 */
export function Stack({
  gap = "md",
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { gap?: Gap }) {
  return <div className={cn("flex min-w-0 flex-col", gaps[gap], className)} {...props} />;
}

const aligns = { start: "items-start", center: "items-center", end: "items-end" } as const;
const justifies = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  between: "justify-between",
} as const;

/** 横並び(狭い幅では折り返す)。 */
export function Cluster({
  gap = "md",
  align = "center",
  justify = "start",
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  gap?: Gap;
  align?: keyof typeof aligns;
  justify?: keyof typeof justifies;
}) {
  return (
    <div
      className={cn("flex flex-wrap", gaps[gap], aligns[align], justifies[justify], className)}
      {...props}
    />
  );
}

const columns = {
  xs: "grid-cols-[repeat(auto-fit,minmax(min(7.5rem,100%),1fr))]",
  // 幅に応じて自動で列数が決まるグリッド(最小幅を下回らない)
  sm: "grid-cols-[repeat(auto-fit,minmax(min(11.25rem,100%),1fr))]",
  md: "grid-cols-[repeat(auto-fit,minmax(min(16.25rem,100%),1fr))]",
} as const;

export function Grid({
  gap = "md",
  min = "md",
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { gap?: Gap; min?: keyof typeof columns }) {
  return <div className={cn("grid", columns[min], gaps[gap], className)} {...props} />;
}
