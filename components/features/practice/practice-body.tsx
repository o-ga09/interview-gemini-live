import type { HTMLAttributes } from "react";

/** 面接中の本体(面接官ステージ + 文字起こしを並べる。狭い幅では縦に積む)。 */
export function PracticeBody(props: HTMLAttributes<HTMLDivElement>) {
  return <div className="flex min-h-0 flex-1 flex-wrap gap-4 px-6 pb-2" {...props} />;
}
