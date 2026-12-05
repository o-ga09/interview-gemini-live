import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/** 文中・見出し付近のテキストリンク。 */
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        "text-sm text-link-text underline-offset-2 transition-colors duration-150 ease-in-out hover:underline",
        className,
      )}
      {...props}
    />
  );
}
