import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatScore, scoreRatio } from "@/lib/score";

export type CriterionResultProps = {
  name: string;
  score: number;
  /** good = 良かった点(teal) / improve = 改善点(coral)。色に加えてタグの文言でも区別する */
  verdict: "good" | "improve";
  verdictLabel: string;
  note: string;
};

/** 評価基準ごとの結果(基準名・タグ・点数・バー・コメント)。 */
export function CriterionResult({
  name,
  score,
  verdict,
  verdictLabel,
  note,
}: CriterionResultProps) {
  const good = verdict === "good";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="min-w-35 flex-1 font-bold">{name}</span>
        <Badge tone={good ? "teal" : "coral"}>{verdictLabel}</Badge>
        <span className="w-9 text-right font-bold">{formatScore(score)}</span>
      </div>
      <Progress value={scoreRatio(score)} tone={good ? "teal" : "coral"} />
      <p className="text-sm text-main-body-lighter">{note}</p>
    </div>
  );
}
