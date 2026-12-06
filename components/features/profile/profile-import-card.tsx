"use client";

import { useRef } from "react";
import { SectionCard } from "@/components/common/section-card";
import { Text } from "@/components/common/text";
import { Button } from "@/components/ui/button";

export type ProfileImportCardProps = {
  pending: boolean;
  onImport: (file: File) => void;
};

/** 応募書類(PDF・テキスト)からプロフィールを取り込む(F-11)。保存はせず、フォームに入れるだけ。結果の表示は画面側(Alert)。 */
export function ProfileImportCard({ pending, onImport }: ProfileImportCardProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <SectionCard title="応募書類から取り込む" tone="primary" compact>
      <Text size="sm">
        職務経歴書などのファイル(PDF・.txt・.md、2.5 MB まで)を読み取り、下のフォームに入れます。
        内容を確認・修正してから「保存する」を押してください。
      </Text>
      <Text size="sm" tone="muted">
        ファイルは
        AI(Gemini)へ送って読み取るだけで、保存しません。氏名・連絡先などは読み取りません。
      </Text>
      <Button variant="secondary" disabled={pending} onClick={() => input.current?.click()}>
        {pending ? "読み取っています…" : "ファイルを選ぶ"}
      </Button>
      <input
        ref={input}
        type="file"
        accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
        hidden
        aria-label="応募書類のファイルを選ぶ"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImport(file);
          e.target.value = "";
        }}
      />
    </SectionCard>
  );
}
