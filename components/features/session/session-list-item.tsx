import type { ReactNode } from "react";
import { ScoreBadge } from "@/components/features/review/score-badge";
import { Badge } from "@/components/ui/badge";

export type SessionListItemProps = {
  skillName: string;
  /** 例: 2026/12/05 19:30 */
  date: string;
  /** 例: 19分42秒 */
  duration: string;
  /** 評価が無いセッションは null */
  score: number | null;
  /** 右端の操作(例: 「振り返りを見る」ボタン) */
  action: ReactNode;
};

/** ホームの「最近のセッション」の 1 行。 */
export function SessionListItem({
  skillName,
  date,
  duration,
  score,
  action,
}: SessionListItemProps) {
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-main-100 bg-sheet-bg px-5 py-3.5 first:border-t-0">
      <div className="min-w-55 flex-1">
        <div className="font-bold">{skillName}</div>
        <div className="text-[0.8125rem] text-main-body-lighter">
          {date} ・ {duration}
        </div>
      </div>
      {score === null ? <Badge>評価なし</Badge> : <ScoreBadge score={score} prefix="総合" />}
      {action}
    </li>
  );
}

/** SessionListItem を並べる枠付きリスト。 */
export function SessionList({ children }: { children: ReactNode }) {
  return (
    <ul className="flex flex-col overflow-hidden rounded-2xl border border-main-200">{children}</ul>
  );
}
