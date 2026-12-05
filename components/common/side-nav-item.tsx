import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type SideNavItemProps = {
  href: string;
  label: string;
  icon: ReactNode;
  /** 現在表示中の画面。aria-current="page" を付ける */
  current?: boolean;
};

export function SideNavItem({ href, label, icon, current = false }: SideNavItemProps) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-input px-3.5 text-[0.9375rem]",
        "transition-colors duration-150 ease-in-out",
        current
          ? "bg-primary-bg font-bold text-primary-ink"
          : "text-main-body-lighter hover:bg-main-100",
      )}
    >
      {icon}
      {label}
    </Link>
  );
}
