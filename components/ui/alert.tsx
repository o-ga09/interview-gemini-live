import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { AlertCircleIcon, WarningIcon } from "./icons";

export type AlertTone = "warning" | "danger" | "info";

// 色だけに頼らず、アイコンと見出し文言を必ず併用する
const tones: Record<AlertTone, { box: string; title: string; icon: ReactNode }> = {
  warning: {
    box: "border-amber bg-amber-bg",
    title: "text-amber-dark",
    icon: <WarningIcon size={24} className="text-amber-dark" />,
  },
  danger: {
    box: "border-danger bg-danger-bg",
    title: "text-danger",
    icon: <AlertCircleIcon size={22} className="text-danger" />,
  },
  info: {
    box: "border-primary-bg-darker bg-primary-bg",
    title: "text-primary-ink",
    icon: <AlertCircleIcon size={22} className="text-primary-ink" />,
  },
};

export type AlertProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  tone?: AlertTone;
  title?: ReactNode;
  /** 右側(折り返し時は下)に置く操作。例: 「再試行」ボタン */
  action?: ReactNode;
};

export function Alert({ tone = "info", title, action, className, children, ...props }: AlertProps) {
  const t = tones[tone];
  return (
    <section
      role={tone === "danger" ? "alert" : undefined}
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border px-5 py-4 text-main-body",
        t.box,
        className,
      )}
      {...props}
    >
      <span className="shrink-0">{t.icon}</span>
      <div className="min-w-60 flex-1 text-sm">
        {title ? <div className={cn("font-bold", t.title)}>{title}</div> : null}
        {children}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </section>
  );
}
