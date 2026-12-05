import { cn } from "@/lib/cn";
import { MicLevelMeter } from "./mic-level-meter";

export type MicCheckRowProps = {
  status: "ok" | "denied";
  /** 入力レベル 0〜1 */
  level?: number;
};

/** 練習開始前のマイク確認行。状態は色だけでなく文言でも示す。 */
export function MicCheckRow({ status, level = 0.8 }: MicCheckRowProps) {
  const ok = status === "ok";
  return (
    <div className="flex flex-wrap items-center gap-3.5">
      <span className="w-27.5 shrink-0 font-bold">マイク</span>
      <MicLevelMeter level={level} disabled={!ok} />
      <span className={cn("text-sm font-bold", ok ? "text-success" : "text-danger")}>
        {ok ? "マイクを使えます" : "マイクが許可されていません"}
      </span>
    </div>
  );
}
