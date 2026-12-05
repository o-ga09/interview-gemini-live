import type { ReactNode } from "react";

export type DescriptionItem = { term: ReactNode; detail: ReactNode };

/** 用語と内容を 2 列で並べる(例: 想定時間 / 必要なプロフィール)。 */
export function DescriptionList({ items }: { items: ReadonlyArray<DescriptionItem> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.map((item, i) => (
        <div key={i} className="contents">
          <dt className="text-main-body-lighter">{item.term}</dt>
          <dd>{item.detail}</dd>
        </div>
      ))}
    </dl>
  );
}
