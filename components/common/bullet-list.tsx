import type { ReactNode } from "react";

/** 箇条書き(説明文用)。 */
export function BulletList({ items }: { items: ReadonlyArray<ReactNode> }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
