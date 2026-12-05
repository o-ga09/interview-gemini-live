import { TranscriptBubble, type Speaker } from "@/components/features/review/transcript-bubble";

export type TranscriptMessage = { id: string; speaker: Speaker; text: string };

/** 面接中のリアルタイム文字起こし。新しい発話はスクリーンリーダーにも丁寧に(polite)通知する。 */
export function TranscriptPanel({ messages }: { messages: ReadonlyArray<TranscriptMessage> }) {
  return (
    <aside
      aria-label="文字起こし"
      className="flex min-h-130 min-w-0 max-w-110 flex-1 basis-85 flex-col gap-3 rounded-3xl border border-main-150 bg-sheet-bg p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold">文字起こし</h2>
        <span className="text-xs text-main-body-lighter">リアルタイム</span>
      </div>
      <div role="log" aria-live="polite" className="flex flex-1 flex-col gap-2.5 overflow-y-auto">
        {messages.map((m) => (
          <TranscriptBubble key={m.id} speaker={m.speaker} text={m.text} />
        ))}
      </div>
    </aside>
  );
}
