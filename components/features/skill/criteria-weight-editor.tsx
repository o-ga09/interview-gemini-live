"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { isWeightTotalValid, totalWeight } from "@/lib/skill";
import type { CriterionWeight } from "./criteria-weight-list";

export type CriteriaWeightEditorProps = {
  criteria: ReadonlyArray<CriterionWeight>;
  onChange: (id: string, weight: number) => void;
};

/** 評価基準の重みの編集欄。合計が 100% でないときは文言でエラーを示す。 */
export function CriteriaWeightEditor({ criteria, onChange }: CriteriaWeightEditorProps) {
  const total = totalWeight(criteria);
  const valid = isWeightTotalValid(total);
  return (
    <div className="flex flex-col gap-3.5">
      {criteria.map((c) => (
        <div key={c.id} className="flex items-center gap-3">
          <label htmlFor={`criterion-${c.id}`} className="min-w-0 flex-1 text-sm font-bold">
            {c.name}
          </label>
          <div className="w-20 shrink-0">
            <Input
              id={`criterion-${c.id}`}
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              value={c.weight}
              aria-invalid={!valid}
              onChange={(e) => onChange(c.id, e.target.valueAsNumber || 0)}
              className="text-right"
            />
          </div>
          <span className="text-sm">%</span>
        </div>
      ))}
      <div className="flex justify-between border-t border-main-100 pt-3 text-sm font-bold">
        <span>合計</span>
        <span className={cn(!valid && "text-danger")} aria-live="polite">
          {valid ? `${total}%` : `${total}%(エラー)`}
        </span>
      </div>
    </div>
  );
}
