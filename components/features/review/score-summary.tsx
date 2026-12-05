import { useId, type ReactNode } from "react";
import { formatScore } from "@/lib/score";

export type ScoreSummaryProps = {
  score: number;
  title?: string;
  /** 総評の文章 */
  children: ReactNode;
};

/** 振り返り画面の総合評価(大きな点数 + 総評)。 */
export function ScoreSummary({ score, title = "総合評価", children }: ScoreSummaryProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-wrap items-center gap-5 rounded-2xl bg-primary-bg p-6 text-main-body"
    >
      <div className="flex items-baseline gap-1.5">
        <span className="text-6xl leading-none font-bold text-primary-ink">
          {formatScore(score)}
        </span>
        <span className="text-main-body-lighter">/ 5</span>
      </div>
      <div className="min-w-55 flex-1">
        <h2 id={headingId} className="text-lg font-bold">
          {title}
        </h2>
        <p className="text-sm">{children}</p>
      </div>
    </section>
  );
}
