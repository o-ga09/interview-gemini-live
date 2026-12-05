import { Badge, type BadgeTone } from "@/components/ui/badge";

import type { PracticePhase } from "@/lib/practice-phase";

export type Phase = PracticePhase;

const phases: Record<Phase, { label: string; tone: BadgeTone }> = {
  ready: { label: "準備中", tone: "neutral" },
  connecting: { label: "接続中…", tone: "amber" },
  live: { label: "面接中", tone: "success" },
  reconnecting: { label: "再接続中…", tone: "amber" },
  ending: { label: "終了処理中…", tone: "amber" },
  done: { label: "完了", tone: "success" },
  error: { label: "エラー", tone: "danger" },
};

/** 練習の進行状態。色に加えて必ず文言で示す。 */
export function PhasePill({ phase }: { phase: Phase }) {
  const { label, tone } = phases[phase];
  return (
    <Badge tone={tone} className="text-[0.8125rem]">
      {label}
    </Badge>
  );
}
