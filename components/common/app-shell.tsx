"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { UserDisplay } from "@/lib/auth/user-display";
import { ClockIcon, HomeIcon, LayersIcon, ShieldIcon, UserIcon } from "@/components/ui/icons";
import { AppSidebar } from "./app-sidebar";
import type { SideNavItemProps } from "./side-nav-item";

type NavEntry = Omit<SideNavItemProps, "current" | "icon"> & {
  icon: ReactNode;
  /** このパスで始まる画面でも「現在の画面」とする */
  matches: ReadonlyArray<string>;
};

const NAV: ReadonlyArray<NavEntry> = [
  { href: "/", label: "ホーム", icon: <HomeIcon />, matches: [] },
  { href: "/skills", label: "面接官スキル", icon: <LayersIcon />, matches: ["/skills"] },
  { href: "/profile", label: "プロフィール", icon: <UserIcon />, matches: ["/profile"] },
  { href: "/history", label: "履歴", icon: <ClockIcon />, matches: ["/history"] },
  { href: "/settings", label: "設定・プライバシー", icon: <ShieldIcon />, matches: ["/settings"] },
];

function isCurrent(entry: NavEntry, pathname: string): boolean {
  if (entry.href === "/") return pathname === "/";
  return entry.matches.some((m) => pathname === m || pathname.startsWith(`${m}/`));
}

/** サイドメニュー + 本文の枠。練習画面(S-5)以外の全画面で使う。 */
export function AppShell({ user, children }: { user: UserDisplay; children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex min-h-screen flex-wrap bg-main-bg">
      <div className="flex shrink-0 grow basis-62 flex-col">
        <AppSidebar
          brandName="面接練習"
          brandTagline="AI 面接官と模擬面接"
          cta={{ href: "/skills", label: "新しい練習を始める" }}
          items={NAV.map((entry) => ({
            href: entry.href,
            label: entry.label,
            icon: entry.icon,
            current: isCurrent(entry, pathname),
          }))}
          user={user}
          footnote="個人利用です。プロフィールと履歴はあなただけが閲覧できます。"
        />
      </div>
      <main className="flex min-w-0 flex-[999_1_35rem] flex-col gap-7 px-10 pt-8 pb-14">
        {children}
      </main>
    </div>
  );
}
