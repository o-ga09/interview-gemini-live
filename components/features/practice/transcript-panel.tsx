"use client";

import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  type ThreadMessageLike,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { TranscriptBubble, type Speaker } from "@/components/features/review/transcript-bubble";

export type TranscriptMessage = { id: string; speaker: Speaker; text: string };

// 文字起こしは assistant-ui の外部ストア・ランタイムで表示する(ADR-0004)。
// 面接官 = assistant、あなた = user。入力欄は無く(音声で対話する)、追記・編集の操作も持たない。
const toThreadMessage = (m: TranscriptMessage): ThreadMessageLike => ({
  id: m.id,
  role: m.speaker === "interviewer" ? "assistant" : "user",
  content: [{ type: "text", text: m.text }],
});

/** 面接中のリアルタイム文字起こし。新しい発話はスクリーンリーダーにも丁寧に(polite)通知する。 */
export function TranscriptPanel({ messages }: { messages: ReadonlyArray<TranscriptMessage> }) {
  const runtime = useExternalStoreRuntime<TranscriptMessage>({
    messages: messages as TranscriptMessage[],
    isRunning: false,
    convertMessage: toThreadMessage,
    onNew: async () => {},
  });
  return (
    <aside
      aria-label="文字起こし"
      className="flex min-h-130 min-w-0 max-w-110 flex-1 basis-85 flex-col gap-3 rounded-3xl border border-main-150 bg-sheet-bg p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold">文字起こし</h2>
        <span className="text-xs text-main-body-lighter">リアルタイム</span>
      </div>
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col">
          <ThreadPrimitive.Viewport
            role="log"
            aria-live="polite"
            className="flex flex-1 flex-col gap-2.5 overflow-y-auto"
          >
            <ThreadPrimitive.Messages>
              {({ message }) => {
                const text = message.content.map((p) => (p.type === "text" ? p.text : "")).join("");
                return (
                  <TranscriptBubble
                    speaker={message.role === "assistant" ? "interviewer" : "user"}
                    text={text}
                  />
                );
              }}
            </ThreadPrimitive.Messages>
          </ThreadPrimitive.Viewport>
        </ThreadPrimitive.Root>
      </AssistantRuntimeProvider>
    </aside>
  );
}
