import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";

export type SectionCardTone = "default" | "primary" | "danger" | "danger-soft";

const tones: Record<SectionCardTone, { box: string; title: string }> = {
  default: { box: "border-main-200 bg-sheet-bg", title: "" },
  // 補足説明などの淡い地(枠なし)
  primary: { box: "border-transparent bg-primary-bg", title: "text-primary-ink" },
  // 入力エラーのあるセクション
  danger: { box: "border-danger bg-sheet-bg", title: "" },
  // 「すべて削除」などの危険操作エリア
  "danger-soft": { box: "border-danger bg-danger-bg", title: "text-danger" },
};

export type SectionCardProps = {
  title: ReactNode;
  /** 見出しの右側に置く操作(例: 「+ 職歴を追加」) */
  actions?: ReactNode;
  tone?: SectionCardTone;
  /** 見出しを視覚的に小さくする(補足用のカード) */
  compact?: boolean;
  children: ReactNode;
  className?: string;
};

/** 見出し付きのセクション。見出しと領域を aria-labelledby で関連付ける。 */
export function SectionCard({
  title,
  actions,
  tone = "default",
  compact = false,
  children,
  className,
}: SectionCardProps) {
  const headingId = useId();
  const t = tones[tone];
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-2xl border p-6 text-main-body",
        compact && "gap-2.5 p-5",
        t.box,
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id={headingId}
          className={cn(compact ? "text-base font-bold" : "text-lg font-bold", t.title)}
        >
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
