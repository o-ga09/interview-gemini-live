import type { ReactNode } from "react";
import { auth } from "@/auth";
import { AppShell } from "@/components/common/app-shell";
import { toUserDisplay } from "@/lib/auth/user-display";

/** サイドメニュー付きの画面(S-1〜S-4, S-6〜S-8)。練習画面(S-5)はこの枠の外。 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  return <AppShell user={toUserDisplay(session?.user)}>{children}</AppShell>;
}
