import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatDuration } from "@/lib/format";
import { formatSpokenDuration } from "@/lib/practice";
import { PhasePill, type Phase } from "./phase-pill";

export type PracticeHeaderProps = {
  skillType: string;
  skillName: string;
  phase: Phase;
  /** 現在の質問番号(1 始まり)と総数 */
  question: { current: number; total: number };
  remainingSeconds: number;
  /** 経過の割合 0〜100 */
  progress: number;
};

/** 面接中のヘッダ(スキル・状態・質問進捗・残り時間)。 */
export function PracticeHeader({
  skillType,
  skillName,
  phase,
  question,
  remainingSeconds,
  progress,
}: PracticeHeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-6 py-4">
      <Badge tone="violet">{skillType}</Badge>
      <span className="font-bold">{skillName}</span>
      <PhasePill phase={phase} />
      <span className="text-sm text-main-body-lighter">
        質問 {question.current} / {question.total}
      </span>
      <span className="ml-auto flex items-center gap-3">
        <Progress value={progress} tone="light" className="h-1.5 w-30" />
        <span
          aria-label={`残り時間 ${formatSpokenDuration(remainingSeconds)}`}
          className="text-xl font-bold tabular-nums"
        >
          {formatDuration(remainingSeconds)}
        </span>
      </span>
    </header>
  );
}
