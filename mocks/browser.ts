// ブラウザ(Service Worker)用。起動方法は docs/api/README.md「モック」を参照。
import { setupWorker } from "msw/browser";
import {
  DEMO_EVALUATIONS,
  DEMO_PROFILE,
  DEMO_SESSIONS,
  DEMO_SKILLS,
  DEMO_TRANSCRIPT,
} from "./demo-data";
import { handlers, seedMockState } from "./handlers";

// 画面確認のため、設計の表示例に合わせたデモデータで始める
seedMockState({
  profile: { ...DEMO_PROFILE },
  skills: DEMO_SKILLS.map((s) => ({ ...s })),
  sessions: DEMO_SESSIONS.map((s) => ({ ...s })),
  transcripts: new Map(DEMO_SESSIONS.map((s) => [s.id, DEMO_TRANSCRIPT.map((t) => ({ ...t }))])),
  evaluations: new Map(DEMO_EVALUATIONS.map((e) => [e.sessionId, { ...e }])),
});

export const worker = setupWorker(...handlers);
