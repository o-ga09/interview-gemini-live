import { cn } from "@/lib/cn";
import { litBarCount } from "@/lib/practice";

// 5 本のバーの高さ(山なり)。レベルが上がるほど左から点灯する
const BAR_HEIGHTS = ["h-2", "h-3.5", "h-5", "h-3", "h-1.5"] as const;

export type MicLevelMeterProps = {
  /** 入力レベル 0〜1 */
  level: number;
  /** 使えない状態(許可されていない等)。点灯させない */
  disabled?: boolean;
};

/** マイク入力レベルのメーター。装飾(隣に状態の文言を必ず併記する)。 */
export function MicLevelMeter({ level, disabled = false }: MicLevelMeterProps) {
  const lit = disabled ? 0 : litBarCount(level, BAR_HEIGHTS.length);
  return (
    <span aria-hidden="true" className="flex h-6 items-end gap-0.75">
      {BAR_HEIGHTS.map((height, i) => (
        <span
          key={i}
          className={cn("w-1.25 rounded-xs", height, i < lit ? "bg-success" : "bg-main-300")}
        />
      ))}
    </span>
  );
}
