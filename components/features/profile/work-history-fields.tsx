"use client";

import { FormField } from "@/components/common/form-field";
import { Grid } from "@/components/common/stack";
import { InsetCard } from "@/components/common/inset-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { WorkHistoryForm } from "@/lib/profile";

export type WorkHistoryFieldsProps = {
  value: WorkHistoryForm;
  onChange: (patch: Partial<Omit<WorkHistoryForm, "key">>) => void;
  onRemove: () => void;
  /** 何件目か(削除ボタンの読み上げ用) */
  index: number;
};

/** 職歴 1 件分の入力欄(会社名・期間・役割・主な実績)。 */
export function WorkHistoryFields({ value, onChange, onRemove, index }: WorkHistoryFieldsProps) {
  return (
    <InsetCard>
      <Grid min="sm" gap="sm">
        <FormField label="会社名">
          <Input value={value.company} onChange={(e) => onChange({ company: e.target.value })} />
        </FormField>
        <FormField label="期間">
          <Input
            placeholder="2020/04 - 現在"
            value={value.period}
            onChange={(e) => onChange({ period: e.target.value })}
          />
        </FormField>
        <FormField label="役割">
          <Input value={value.role} onChange={(e) => onChange({ role: e.target.value })} />
        </FormField>
      </Grid>
      <FormField label="主な実績" hint="1 行に 1 つ書くと、実績ごとに伝わります。">
        <Textarea
          rows={2}
          value={value.achievements}
          onChange={(e) => onChange({ achievements: e.target.value })}
        />
      </FormField>
      <div>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`職歴 ${index + 1} 件目を削除`}
          onClick={onRemove}
        >
          この職歴を削除
        </Button>
      </div>
    </InsetCard>
  );
}
