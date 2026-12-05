import { Badge } from "@/components/ui/badge";

export type TopicListProps = {
  topics: ReadonlyArray<string>;
  /** 指定すると末尾に「+ 観点を追加」の破線ボタンを出す(編集画面用) */
  onAdd?: () => void;
  addLabel?: string;
};

/** 質問の観点のチップ一覧。 */
export function TopicList({ topics, onAdd, addLabel = "+ 観点を追加" }: TopicListProps) {
  return (
    <ul className="flex flex-wrap gap-2">
      {topics.map((topic) => (
        <li key={topic}>
          <Badge tone="primary" className="py-1 text-[0.8125rem]">
            {topic}
          </Badge>
        </li>
      ))}
      {onAdd ? (
        <li>
          <button
            type="button"
            onClick={onAdd}
            className="min-h-8 rounded-full border border-dashed border-main-550 bg-main-bg px-3 text-[0.8125rem] text-main-body-lighter transition-colors duration-150 ease-in-out hover:bg-main-75"
          >
            {addLabel}
          </button>
        </li>
      ) : null}
    </ul>
  );
}
