"use client";

import { useId } from "react";
import { Switch } from "@/components/ui/switch";

export type SettingToggleRowProps = {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/** 設定のオン/オフ 1 行(ラベル・補足・スイッチ)。 */
export function SettingToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
}: SettingToggleRowProps) {
  const labelId = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div id={labelId} className="font-bold">
          {label}
        </div>
        <div className="text-[0.8125rem] text-main-body-lighter">{description}</div>
      </div>
      <Switch aria-labelledby={labelId} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
