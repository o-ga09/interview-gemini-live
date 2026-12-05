import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { PhasePill, type Phase } from "./phase-pill";

export type PracticeSetupCardProps = {
  skillType: string;
  skillName: string;
  minutes: number;
  phase: Phase;
  /** マイク確認・プロフィール選択などの設定欄 */
  children: ReactNode;
  /** 「戻る」「面接を開始する」など */
  actions: ReactNode;
  /** 設定欄の上に出す警告(マイクが使えない等) */
  notice?: ReactNode;
};

/** 練習前(準備中・接続中)の中央カード。ダーク面の上に置く。 */
export function PracticeSetupCard({
  skillType,
  skillName,
  minutes,
  phase,
  children,
  actions,
  notice,
}: PracticeSetupCardProps) {
  return (
    <div className="flex flex-1 items-center justify-center px-6 py-10">
      <section
        aria-labelledby="practice-setup-title"
        className="flex w-full max-w-160 flex-col gap-5.5 rounded-3xl border border-main-150 bg-sheet-bg p-8"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge tone="violet">{skillType}</Badge>
          <PhasePill phase={phase} />
        </div>
        <div>
          <h1 id="practice-setup-title" className="text-[1.625rem] font-bold">
            {skillName}
          </h1>
          <p className="text-sm text-main-body-lighter">
            約 {minutes} 分 ・ 面接官に声で話しかけて練習します
          </p>
        </div>
        {notice}
        <div className="flex flex-col gap-3.5 border-t border-main-150 pt-4.5">{children}</div>
        <div className="flex flex-wrap justify-end gap-2.5">{actions}</div>
      </section>
    </div>
  );
}
