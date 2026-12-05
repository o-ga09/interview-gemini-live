import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ApiMockingProvider } from "@/components/providers/api-mocking-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "面接練習", template: "%s | 面接練習" },
  description: "Gemini Live API を使った AI 面接練習アプリ",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>
        <QueryProvider>
          <ApiMockingProvider>{children}</ApiMockingProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
