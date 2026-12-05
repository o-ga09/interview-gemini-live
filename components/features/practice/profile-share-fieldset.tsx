"use client";

import { Checkbox } from "@/components/ui/checkbox";

export type ShareOption = { id: string; label: string; checked: boolean };

export type ProfileShareFieldsetProps = {
  options: ReadonlyArray<ShareOption>;
  onChange: (id: string, checked: boolean) => void;
};

/** 面接官(Gemini)へ伝えるプロフィール項目の選択。送信する内容を開始前に選ばせる。 */
export function ProfileShareFieldset({ options, onChange }: ProfileShareFieldsetProps) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 font-bold">面接官に伝えるプロフィール</legend>
      {options.map((o) => (
        <label key={o.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
          <Checkbox checked={o.checked} onChange={(e) => onChange(o.id, e.target.checked)} />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}
