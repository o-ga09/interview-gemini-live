import type { ReactNode } from "react";
import { AppShell } from "@/components/common/app-shell";

/** サイドメニュー付きの画面(S-1〜S-4, S-6〜S-8)。練習画面(S-5)はこの枠の外。 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
