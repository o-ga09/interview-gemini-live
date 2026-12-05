import type { TranscriptMessage } from "@/lib/session-view";

export type TranscriptSpeaker = TranscriptMessage["speaker"];

/**
 * 文字起こしの断片を吹き出し列に反映する。Live API の文字起こしは断片(差分)で届くため、
 * 直前が同じ話者の「開いた」吹き出しなら追記し、そうでなければ新しい吹き出しを作る。
 * 話者が変わる・ターンが終わる(closeOpen)と、その吹き出しは閉じる。
 */
export type TranscriptState = {
  messages: TranscriptMessage[];
  /** 追記できる吹き出しの話者(無ければ null) */
  open: TranscriptSpeaker | null;
};

export const emptyTranscript: TranscriptState = { messages: [], open: null };

export function applyChunk(
  state: TranscriptState,
  speaker: TranscriptSpeaker,
  text: string,
): TranscriptState {
  if (text.trim() === "") return state;
  const last = state.messages[state.messages.length - 1];
  if (state.open === speaker && last?.speaker === speaker) {
    const messages = [...state.messages.slice(0, -1), { ...last, text: last.text + text }];
    return { messages, open: speaker };
  }
  const message = { id: String(state.messages.length), speaker, text: text.trimStart() };
  return { messages: [...state.messages, message], open: speaker };
}

/** ターンの区切り(turnComplete / interrupted)。次の断片は新しい吹き出しになる。 */
export function closeOpen(state: TranscriptState): TranscriptState {
  return state.open === null ? state : { ...state, open: null };
}
