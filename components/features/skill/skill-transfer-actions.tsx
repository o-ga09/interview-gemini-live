"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/button";

export type SkillTransferActionsProps = {
  disabled?: boolean;
  onExport: () => void;
  onImport: (file: File) => void;
};

/** スキルのエクスポート/インポートのボタン(F-13)。インポートはファイル選択を開く。 */
export function SkillTransferActions({ disabled, onExport, onImport }: SkillTransferActionsProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="secondary" disabled={disabled} onClick={onExport}>
        エクスポート
      </Button>
      <Button variant="secondary" disabled={disabled} onClick={() => input.current?.click()}>
        インポート
      </Button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="スキルのファイルを選ぶ"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImport(file);
          // 同じファイルをもう一度選べるようにする
          e.target.value = "";
        }}
      />
    </>
  );
}
