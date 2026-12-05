import type { ReactNode } from "react";
import { Text } from "./text";

export type EmptyStateProps = {
  title: string;
  description?: string;
  /** 次の行動(例: 「練習を始める」ボタン) */
  action?: ReactNode;
};

/** データが 0 件のときの表示。 */
export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-main-300 px-6 py-10 text-center">
      <Text bold size="lg">
        {title}
      </Text>
      {description ? (
        <Text tone="muted" size="sm">
          {description}
        </Text>
      ) : null}
      {action}
    </div>
  );
}
