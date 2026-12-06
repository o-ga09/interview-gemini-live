// docs/api/openapi.yaml のレスポンス例に対応するモックデータ。
export const SKILL_STANDARD_HR = {
  id: "0b7b6a0e-8a3c-4a52-9b0e-1d2f3a4b5c01",
  slug: "hr-general",
  version: 1,
  kind: "standard",
  name: "一般的な人事面接",
  body: "# 人事面接\n志望動機・実績・チームワークを確認する。",
  createdAt: "2026-12-01T00:00:00Z",
} as const;

export const SKILL_STANDARD_TECH = {
  id: "0b7b6a0e-8a3c-4a52-9b0e-1d2f3a4b5c02",
  slug: "tech-interview",
  version: 1,
  kind: "standard",
  name: "技術面接",
  body: "# 技術面接\n設計判断と実績の深掘りを行う。",
  createdAt: "2026-12-01T00:00:00Z",
} as const;

export const PROFILE = {
  id: "7b0f3a5e-2f55-4c43-9a43-3c1f6f4a9d10",
  workHistory: [
    {
      company: "株式会社サンプル",
      role: "バックエンドエンジニア",
      from: "2019-04",
      to: null,
      achievements: ["決済基盤の移行を主導した"],
    },
  ],
  skills: ["Go", "PostgreSQL"],
  education: [{ school: "サンプル大学", field: "情報工学", graduatedOn: "2019-03" }],
  target: {
    company: "株式会社ターゲット",
    role: "テックリード",
    jobSummary: "決済プラットフォームの設計と開発",
  },
  selfPr: "小さく作って早く検証することを大切にしています。",
  createdAt: "2026-12-05T01:00:00Z",
  updatedAt: "2026-12-05T01:00:00Z",
};

export const SESSION_COMPLETED = {
  id: "c1d2e3f4-0000-4000-8000-000000000001",
  skillId: SKILL_STANDARD_HR.id,
  model: "gemini-3.8-live",
  status: "completed",
  startedAt: "2026-12-04T10:00:00Z",
  endedAt: "2026-12-04T10:15:00Z",
};

export const TRANSCRIPT = [
  {
    seq: 0,
    speaker: "interviewer",
    text: "自己紹介をお願いします。",
    spokenAt: "2026-12-04T10:00:05Z",
  },
  {
    seq: 1,
    speaker: "candidate",
    text: "バックエンドエンジニアとして 5 年働いています。",
    spokenAt: "2026-12-04T10:00:20Z",
  },
];

export const EVALUATION = {
  id: "e1e2e3e4-0000-4000-8000-000000000001",
  sessionId: SESSION_COMPLETED.id,
  scores: [
    { criterion: "論理性", score: 4, maxScore: 5, comment: "結論から話せている。" },
    { criterion: "実績の具体性", score: 3, maxScore: 5, comment: "数字での裏付けが欲しい。" },
  ],
  summary: "全体として落ち着いて回答できていました。実績を数字で示すとさらに良くなります。",
  method: "post-session-text-model",
  createdAt: "2026-12-04T10:16:00Z",
};
