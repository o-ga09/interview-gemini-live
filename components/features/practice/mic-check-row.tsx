import { cn } from "@/lib/cn";
import { MicLevelMeter } from "./mic-level-meter";

export type MicCheckRowProps = {
  status: "checking" | "ok" | "denied";
  /** 入力レベル 0〜1 */
  level?: number;
};

const labels = {
  checking: "マイクを確認しています…",
  ok: "マイクを使えます",
  denied: "マイクが許可されていません",
} as const;

/** 練習開始前のマイク確認行。状態は色だけでなく文言でも示す。 */
export function MicCheckRow({ status, level = 0.8 }: MicCheckRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-3.5">
      <span className="w-27.5 shrink-0 font-bold">マイク</span>
      <MicLevelMeter level={level} disabled={status !== "ok"} />
      <span
        className={cn(
          "text-sm font-bold",
          status === "ok" && "text-success",
          status === "denied" && "text-danger",
        )}
      >
        {labels[status]}
      </span>
    </div>
  );
}
