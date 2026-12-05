import type { ReactNode } from "react";

/** ラベルと入力を横に並べる(例: 履歴の「面接官で絞り込み」)。入力の幅は固定。 */
export function InlineField({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm font-bold">
      {label}
      <span className="block w-60 font-normal">{children}</span>
    </label>
  );
}
