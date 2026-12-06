"use client";

import { SectionCard } from "@/components/common/section-card";
import { Text } from "@/components/common/text";
import { Button } from "@/components/ui/button";

export type RecordingPlayerProps = {
  /** 再生用の署名付き URL(短時間だけ有効) */
  url: string;
  /** 保存期限(表示用に整形済み。例: 2027/06/03) */
  expiresOn: string;
  pending: boolean;
  onDelete: () => void;
};

/** 保存した練習音声の再生欄(F-12)。再生と、録音だけの削除ができる。 */
export function RecordingPlayer({ url, expiresOn, pending, onDelete }: RecordingPlayerProps) {
  return (
    <SectionCard
      title="録音"
      compact
      actions={
        <Button variant="danger-outline" size="sm" disabled={pending} onClick={onDelete}>
          録音を削除
        </Button>
      }
    >
      <audio controls preload="metadata" src={url} className="w-full" aria-label="練習音声の録音" />
      <Text size="sm" tone="muted">
        あなたと面接官の音声です。{expiresOn} まで保存されます(それ以降は自動で削除されます)。
      </Text>
    </SectionCard>
  );
}
