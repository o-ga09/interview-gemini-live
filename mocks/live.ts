// 画面確認用の面接官。Gemini Live API には接続せず、台本どおりに文字起こしを流す。
// WebSocket の Live API を再現したテスト用サーバーは mocks/live-server.ts。
import type {
  LiveConnectParams,
  LiveConnection,
  LiveTranscriptEvent,
} from "../lib/live/live-client";

type Line = LiveTranscriptEvent & { at: number };

/** at は、面接開始(一時停止を除く)からの秒数。 */
export const MOCK_SCRIPT: ReadonlyArray<Line> = [
  {
    at: 1,
    speaker: "interviewer",
    text: "本日はよろしくお願いします。まず、自己紹介と志望動機を簡単にお話しください。",
  },
  {
    at: 6,
    speaker: "user",
    text: "よろしくお願いします。バックエンドエンジニアとして 5 年間、決済系のサービスを担当してきました。御社の……",
  },
  {
    at: 11,
    speaker: "interviewer",
    text: "ありがとうございます。決済系で特に力を入れたことは何ですか?",
  },
  { at: 15, speaker: "user", text: "障害時の復旧手順を整理し、対応時間を短くしました。" },
  {
    at: 20,
    speaker: "interviewer",
    text: "では、これまでで一番成果を出せたプロジェクトについて、あなたの役割を中心に教えてください。",
  },
  { at: 28, speaker: "user", text: "決済基盤の移行です。設計から切り替えまでを主導しました。" },
  {
    at: 33,
    speaker: "interviewer",
    text: "移行で一番苦労した点と、どう乗り越えたかを教えてください。",
  },
];

export function connectMockLive({ onTranscript }: LiveConnectParams): LiveConnection {
  let t = 0;
  let paused = false;
  let micOn = true;

  const timer = setInterval(() => {
    if (paused) return;
    t += 1;
    for (const line of MOCK_SCRIPT) {
      if (line.at !== t) continue;
      // マイクを切っている間は、自分の発話は届かない
      if (line.speaker === "user" && !micOn) continue;
      onTranscript({ speaker: line.speaker, text: line.text, kind: "message" });
    }
  }, 1000);

  return {
    setMicEnabled: (enabled) => {
      micOn = enabled;
    },
    interrupt: () => {},
    setPaused: (p) => {
      paused = p;
    },
    stopRecording: async () => null,
    retry: () => {},
    close: () => clearInterval(timer),
  };
}
