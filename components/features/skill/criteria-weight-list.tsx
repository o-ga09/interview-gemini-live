import { Progress } from "@/components/ui/progress";

export type CriterionWeight = { id: string; name: string; weight: number };

/** 評価基準と重みの読み取り用一覧(スキルのプレビュー)。バーの満点は 50%(= 全幅)。 */
export function CriteriaWeightList({ criteria }: { criteria: ReadonlyArray<CriterionWeight> }) {
  return (
    <ul className="flex flex-col gap-2">
      {criteria.map((c) => (
        <li key={c.id} className="flex items-center gap-3 text-sm">
          <span className="w-36 shrink-0">{c.name}</span>
          <Progress value={c.weight * 2} className="flex-1" />
          <span className="w-10 shrink-0 text-right font-bold">{c.weight}%</span>
        </li>
      ))}
    </ul>
  );
}
