import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { FormField } from "./form-field";

export type NumberFieldProps = {
  label: ReactNode;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  hint?: ReactNode;
  /** 幅を小さく固定する(設定の分数など)。省略時は列の幅いっぱい */
  compact?: boolean;
};

/** ラベル付きの数値入力。値は number で受け渡す(空欄は 0)。 */
export function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max,
  hint,
  compact,
}: NumberFieldProps) {
  return (
    <FormField label={label} hint={hint} className={compact ? "w-35" : undefined}>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.valueAsNumber || 0)}
      />
    </FormField>
  );
}
