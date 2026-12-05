// 画面確認用のデモデータ(画面設計 Artifact の表示例に合わせる)。ブラウザのモックでだけ投入する。
// API の契約テスト(handlers.test.ts)は fixtures.ts の最小データを使うため、ここは影響しない。
import type { Evaluation, Session, Skill, TranscriptTurn } from "../lib/api/types";
import {
  type SkillDefinition,
  buildDescription,
  buildPersona,
  serializeSkillDefinition,
} from "../lib/skill-definition";
import { PROFILE } from "./fixtures";

const ID = (n: number) => `0b7b6a0e-8a3c-4a52-9b0e-1d2f3a4b5c${String(n).padStart(2, "0")}`;

function skill(
  n: number,
  slug: string,
  kind: Skill["kind"],
  name: string,
  def: Omit<SkillDefinition, "description" | "persona"> & { description?: string },
): Skill {
  const definition: SkillDefinition = {
    ...def,
    persona: buildPersona(def.type, def.tone),
    description: def.description ?? buildDescription(def.topics),
  };
  return {
    id: ID(n),
    slug,
    version: 1,
    kind,
    name,
    body: serializeSkillDefinition(definition),
    createdAt: "2026-12-01T00:00:00Z",
  };
}

const crit = (names: Array<[string, number]>) =>
  names.map(([name, weight], i) => ({ id: `c${i + 1}`, name, weight }));

export const DEMO_SKILLS: Skill[] = [
  skill(1, "hr-general", "standard", "一般的な人事面接", {
    type: "人事担当",
    tone: "丁寧",
    voice: "A",
    description: "志望動機・自己 PR・価値観を中心にした、一般的な一次面接。",
    topics: ["志望動機", "自己 PR", "強みと弱み", "キャリアの方向性", "逆質問"],
    phases: { intro: 2, main: 14, questions: 3, closing: 1 },
    criteria: crit([
      ["志望動機の一貫性", 30],
      ["実績の具体性", 30],
      ["話の構成", 25],
      ["逆質問の質", 15],
    ]),
    extraInstruction: "",
    requirements: [
      { scope: "target", required: true },
      { scope: "workHistory", required: false },
    ],
    questionCount: 8,
  }),
  skill(2, "tech-interview", "standard", "技術面接", {
    type: "技術面接官",
    tone: "フラット",
    voice: "A",
    description: "設計判断や障害対応など、技術の深さを掘り下げる面接。",
    topics: ["設計判断の理由", "トレードオフ", "障害対応", "チーム開発"],
    phases: { intro: 2, main: 22, questions: 4, closing: 2 },
    criteria: crit([
      ["技術的な正確さ", 35],
      ["設計意図の説明", 30],
      ["課題解決のプロセス", 20],
      ["話の構成", 15],
    ]),
    extraInstruction: "",
    requirements: [
      { scope: "workHistory", required: true },
      { scope: "skills", required: true },
    ],
    questionCount: 8,
  }),
  skill(3, "pressure", "standard", "圧迫気味の面接", {
    type: "圧迫気味",
    tone: "厳しめ",
    voice: "A",
    description: "厳しめの追及に、動じず答える練習をする面接。",
    topics: ["答えへの反論", "数字の根拠", "離職理由", "想定外の質問"],
    phases: { intro: 2, main: 14, questions: 3, closing: 1 },
    criteria: crit([
      ["冷静さ", 30],
      ["根拠の提示", 30],
      ["簡潔さ", 20],
      ["切り返し", 20],
    ]),
    extraInstruction: "",
    requirements: [
      { scope: "target", required: true },
      { scope: "workHistory", required: false },
    ],
    questionCount: 8,
  }),
  skill(4, "hr-second-job", "custom", "人事面接(転職2社目向け)", {
    type: "人事担当",
    tone: "丁寧",
    voice: "A",
    description: "転職理由と実績の深掘りを重視した、自作のスキル。",
    topics: ["志望動機", "実績の深掘り", "転職理由"],
    phases: { intro: 2, main: 14, questions: 3, closing: 1 },
    criteria: crit([
      ["志望動機の一貫性", 40],
      ["実績の具体性", 35],
      ["話の構成", 25],
    ]),
    extraInstruction: "答えが短いときは「具体的には?」と一度だけ深掘りする。",
    requirements: [
      { scope: "target", required: true },
      { scope: "workHistory", required: true },
    ],
    questionCount: 8,
  }),
];

const session = (n: number, skillIdx: number, start: string, end: string): Session => ({
  id: `c1d2e3f4-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
  skillId: DEMO_SKILLS[skillIdx].id,
  model: "gemini-4-live",
  status: "completed",
  startedAt: start,
  endedAt: end,
});

// 新しい順(一覧 API の並び)
export const DEMO_SESSIONS: Session[] = [
  session(1, 0, "2026-12-05T10:30:00Z", "2026-12-05T10:49:42Z"),
  session(2, 1, "2026-12-03T12:10:00Z", "2026-12-03T12:38:05Z"),
  session(3, 2, "2026-11-29T11:00:00Z", "2026-11-29T11:17:51Z"),
  session(4, 0, "2026-11-24T10:45:00Z", "2026-11-24T11:05:03Z"),
];

const SCORES: number[][] = [
  [4.2, 3.4, 4.0, 3.6],
  [3.6, 3.2, 3.4, 3.4],
  [3.0, 3.4, 2.8, 3.2],
  [3.8, 3.2, 3.6, 3.4],
];

const COMMENTS: Record<string, [string, string]> = {
  志望動機の一貫性: [
    "転職理由から志望先への流れが自然で、一貫していました。",
    "志望動機の根拠をもう一段具体的にすると伝わります。",
  ],
  実績の具体性: [
    "数字を添えた説明で、実績に説得力がありました。",
    "「対応時間を短くした」に数字がありません。何分から何分になったかを添えましょう。",
  ],
  話の構成: [
    "結論から話せており、聞き手が追いやすい構成でした。",
    "結論を先に述べると、さらに伝わりやすくなります。",
  ],
  逆質問の質: [
    "入社後の役割を踏まえた、良い逆質問でした。",
    "逆質問が 1 つだけでした。入社後の役割に関する質問を 1 つ足せます。",
  ],
};

function evaluationFor(s: Session, scores: number[]): Evaluation {
  const def = JSON.parse(DEMO_SKILLS.find((k) => k.id === s.skillId)!.body) as SkillDefinition;
  return {
    id: s.id.replace("c1d2e3f4", "e1e2e3e4"),
    sessionId: s.id,
    scores: def.criteria.map((c, i) => {
      const score = scores[i];
      const [good, improve] = COMMENTS[c.name] ?? [
        "落ち着いて答えられていました。",
        "もう少し具体例を足せます。",
      ];
      return { criterion: c.name, score, maxScore: 5, comment: score >= 4 ? good : improve };
    }),
    summary:
      "結論から話せており、実績の説明に説得力があります。数字での裏付けを増やすと、さらに伝わります。",
    method: "post-session-text-model",
    createdAt: s.endedAt ?? s.startedAt,
  };
}

export const DEMO_EVALUATIONS: Evaluation[] = DEMO_SESSIONS.map((s, i) =>
  evaluationFor(s, SCORES[i]),
);

const turn = (seq: number, speaker: TranscriptTurn["speaker"], text: string): TranscriptTurn => ({
  seq,
  speaker,
  text,
  spokenAt: new Date(Date.parse(DEMO_SESSIONS[0].startedAt) + seq * 40_000).toISOString(),
});

export const DEMO_TRANSCRIPT: TranscriptTurn[] = [
  turn(
    0,
    "interviewer",
    "本日はよろしくお願いします。まず、自己紹介と志望動機を簡単にお話しください。",
  ),
  turn(
    1,
    "candidate",
    "よろしくお願いします。バックエンドエンジニアとして 5 年間、決済系のサービスを担当してきました。御社の……",
  ),
  turn(2, "interviewer", "ありがとうございます。決済系で特に力を入れたことは何ですか?"),
  turn(3, "candidate", "障害時の復旧手順を整理し、対応時間を短くしました。"),
  turn(
    4,
    "interviewer",
    "では、これまでで一番成果を出せたプロジェクトについて、あなたの役割を中心に教えてください。",
  ),
];

export { PROFILE as DEMO_PROFILE };
