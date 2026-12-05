import { Badge } from "@/components/ui/badge";
import { formatScore } from "@/lib/score";

export type ScoreBadgeProps = {
  score: number;
  /** 先頭に付ける語(例: 「総合」) */
  prefix?: string;
};

/** 総合評価のバッジ(例: 総合 3.8 / 5)。 */
export function ScoreBadge({ score, prefix }: ScoreBadgeProps) {
  return (
    <Badge tone="teal" className="text-[0.8125rem]">
      {prefix ? `${prefix} ` : ""}
      {formatScore(score)} / 5
    </Badge>
  );
}
