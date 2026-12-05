import { type ReactNode, useId } from "react";

export type SectionProps = {
  title: ReactNode;
  /** 見出しの右側(例: 「履歴をすべて見る」リンク) */
  actions?: ReactNode;
  children: ReactNode;
};

/** 枠なしの見出し付きセクション(ホームの「最近のセッション」など)。 */
export function Section({ title, actions, children }: SectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-lg font-bold">
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
