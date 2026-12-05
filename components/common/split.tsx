import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** 2 カラム(狭い幅では縦に積む)。中身は Pane。 */
export function Split({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-wrap items-start gap-6", className)} {...props} />;
}

const sizes = {
  // 折り返す最小幅の目安(px 相当)
  sm: "basis-90",
  md: "basis-100",
  lg: "basis-130",
  // 補足用の細いカラム
  aside: "basis-65 max-w-85",
} as const;

export type PaneProps = HTMLAttributes<HTMLDivElement> & {
  size?: keyof typeof sizes;
  /** 余った幅を優先して取る(主カラム) */
  grow?: boolean;
};

export function Pane({ size = "md", grow = false, className, ...props }: PaneProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-5",
        grow ? "flex-[999_1_0%]" : "flex-[1_1_0%]",
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}
