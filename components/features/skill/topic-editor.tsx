"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addTopic } from "@/lib/skill-definition";
import { TopicList } from "./topic-list";

export type TopicEditorProps = {
  topics: ReadonlyArray<string>;
  onChange: (topics: string[]) => void;
};

/** 質問の観点の編集。「+ 観点を追加」で入力欄を開く。 */
export function TopicEditor({ topics, onChange }: TopicEditorProps) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");

  const commit = () => {
    onChange(addTopic(topics, draft));
    setDraft("");
    setAdding(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <TopicList topics={topics} onAdd={adding ? undefined : () => setAdding(true)} />
      {adding ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-50 flex-1">
            <Input
              autoFocus
              aria-label="追加する観点"
              placeholder="例: 転職理由"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // 日本語入力の変換確定の Enter では追加しない
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  commit();
                }
              }}
            />
          </div>
          <Button disabled={draft.trim() === ""} onClick={commit}>
            追加
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setDraft("");
              setAdding(false);
            }}
          >
            キャンセル
          </Button>
        </div>
      ) : null}
    </div>
  );
}
