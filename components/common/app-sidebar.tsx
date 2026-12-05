import Link from "next/link";
import type { ReactNode } from "react";
import { MicIcon, PlusIcon } from "@/components/ui/icons";
import type { UserDisplay } from "@/lib/auth/user-display";
import { SideNavItem, type SideNavItemProps } from "./side-nav-item";
import { UserBadge } from "./user-badge";

export type AppSidebarProps = {
  brandName: string;
  brandTagline: string;
  /** 主要 CTA(例: 「新しい練習を始める」) */
  cta: { href: string; label: string };
  items: ReadonlyArray<SideNavItemProps>;
  /** ログイン中のユーザー */
  user: UserDisplay;
  footnote?: ReactNode;
};

/** 全画面共通のサイドメニュー(練習画面を除く)。 */
export function AppSidebar({
  brandName,
  brandTagline,
  cta,
  items,
  user,
  footnote,
}: AppSidebarProps) {
  return (
    <nav
      aria-label="メインメニュー"
      className="flex min-w-0 flex-1 flex-col gap-6 border-r border-main-200 bg-main-50 px-4 py-6"
    >
      <div className="flex items-center gap-2.5 px-2">
        <div
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-input bg-primary text-primary-text"
        >
          <MicIcon size={20} />
        </div>
        <div className="text-base leading-tight font-bold">
          {brandName}
          <br />
          <span className="text-xs font-normal text-main-body-lighter">{brandTagline}</span>
        </div>
      </div>

      <Link
        href={cta.href}
        className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary text-[0.9375rem] font-bold text-primary-text transition-colors duration-150 ease-in-out hover:bg-primary-dark active:bg-primary-darker"
      >
        <PlusIcon size={18} strokeWidth={2.2} />
        {cta.label}
      </Link>

      <ul className="flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.href}>
            <SideNavItem {...item} />
          </li>
        ))}
      </ul>

      <div className="mt-auto flex flex-col gap-4">
        <UserBadge user={user} />
        {footnote ? <p className="px-2 text-xs text-main-body-lighter">{footnote}</p> : null}
      </div>
    </nav>
  );
}
