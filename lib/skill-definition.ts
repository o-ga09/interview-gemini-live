import type { ProfileScope, Skill } from "./api/types";
import { WEIGHT_TOTAL, isWeightTotalValid, totalWeight } from "./skill";

/**
 * スキル定義(面接官の振る舞い)。API の Skill.body に JSON 文字列として載せる。
 * スキルの記述形式は仕様 §6.3(Q6)が未確定のため、確定するまでの暫定形式。
 * 形式を変えるときはこのファイルの parse / serialize だけを差し替える。
 */

export const INTERVIEWER_TYPES = [
  "人事担当",
  "現場マネージャー",
  "技術面接官",
  "圧迫気味",
] as const;
export const TONES = ["丁寧", "フラット", "厳しめ"] as const;
export const VOICES = [
  { id: "A", label: "声 A(落ち着いた)" },
  { id: "B", label: "声 B(明るい)" },
] as const;

export type InterviewerType = (typeof INTERVIEWER_TYPES)[number];
export type Tone = (typeof TONES)[number];
export type VoiceId = (typeof VOICES)[number]["id"];

export type SkillCriterion = { id: string; name: string; weight: number };

export type SkillPhases = {
  /** 導入(分) */
  intro: number;
  /** 本編(分) */
  main: number;
  /** 逆質問(分) */
  questions: number;
  /** 締め(分) */
  closing: number;
};

export type ProfileRequirement = { scope: ProfileScope; required: boolean };

export type SkillDefinition = {
  type: InterviewerType;
  tone: Tone;
  voice: VoiceId;
  /** 一覧カードの説明 */
  description: string;
  /** プレビューに出す面接官の人物像 */
  persona: string;
  /** 質問の観点 */
  topics: string[];
  phases: SkillPhases;
  criteria: SkillCriterion[];
  /** 面接官への追加指示 */
  extraInstruction: string;
  /** スキルが求めるプロフィール項目 */
  requirements: ProfileRequirement[];
  /** 質問数の目安(面接中ヘッダの「質問 n / m」) */
  questionCount: number;
};

export const DEFAULT_PHASES: SkillPhases = { intro: 2, main: 14, questions: 3, closing: 1 };
export const DEFAULT_QUESTION_COUNT = 8;

export function defaultDefinition(): SkillDefinition {
  return {
    type: "人事担当",
    tone: "丁寧",
    voice: "A",
    description: "",
    persona: "",
    topics: [],
    phases: { ...DEFAULT_PHASES },
    criteria: [
      { id: "c1", name: "志望動機の一貫性", weight: 30 },
      { id: "c2", name: "実績の具体性", weight: 30 },
      { id: "c3", name: "話の構成", weight: 25 },
      { id: "c4", name: "逆質問の質", weight: 15 },
    ],
    extraInstruction: "",
    requirements: [{ scope: "target", required: true }],
    questionCount: DEFAULT_QUESTION_COUNT,
  };
}

const SCOPE_LABELS: Record<ProfileScope, string> = {
  target: "志望先",
  workHistory: "職歴",
  skills: "スキル",
  education: "学歴",
  selfPr: "自己 PR",
};

export function scopeLabel(scope: ProfileScope): string {
  return SCOPE_LABELS[scope];
}

/** 想定時間(分)。導入・本編・逆質問・締めの合計。 */
export function totalMinutes(phases: SkillPhases): number {
  return phases.intro + phases.main + phases.questions + phases.closing;
}

/** 必要なプロフィールの表示(例: 志望先(必須)・職歴)。 */
export function formatRequirements(requirements: ReadonlyArray<ProfileRequirement>): string {
  if (requirements.length === 0) return "なし";
  return requirements.map((r) => `${scopeLabel(r.scope)}${r.required ? "(必須)" : ""}`).join("・");
}

/** 面接官タイプと口調から、プレビュー用の人物像を作る。 */
export function buildPersona(type: InterviewerType, tone: Tone): string {
  return `${tone}な口調の${type}。`;
}

/** 質問の観点から、一覧カード用の説明を作る。 */
export function buildDescription(topics: ReadonlyArray<string>): string {
  if (topics.length === 0) return "質問の観点が未設定のスキル。";
  return `${topics.slice(0, 3).join("・")}を中心にした面接。`;
}

function isOneOf<T extends string>(list: ReadonlyArray<T>, v: unknown): v is T {
  return typeof v === "string" && (list as ReadonlyArray<string>).includes(v);
}

function asNumber(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
}

function asStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];
}

/**
 * Skill.body を定義として読む。壊れている・旧形式の本文でも落とさず、既定値で補う。
 * (形式が確定する前に保存された本文を読めなくしないため)
 */
export function parseSkillDefinition(body: string): SkillDefinition {
  const base = defaultDefinition();
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { ...base, criteria: [], requirements: [] };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...base, criteria: [], requirements: [] };
  }
  const r = raw as Record<string, unknown>;
  const phases = (r.phases ?? {}) as Record<string, unknown>;

  const criteria: SkillCriterion[] = Array.isArray(r.criteria)
    ? r.criteria.flatMap((c, i) => {
        const o = c as Record<string, unknown> | null;
        if (!o || typeof o.name !== "string") return [];
        return [
          {
            id: typeof o.id === "string" ? o.id : `c${i + 1}`,
            name: o.name,
            weight: asNumber(o.weight, 0),
          },
        ];
      })
    : [];

  const requirements: ProfileRequirement[] = Array.isArray(r.requirements)
    ? r.requirements.flatMap((q) => {
        const o = q as Record<string, unknown> | null;
        if (!o || !isOneOf(Object.keys(SCOPE_LABELS) as ProfileScope[], o.scope)) return [];
        return [{ scope: o.scope as ProfileScope, required: o.required === true }];
      })
    : [];

  return {
    type: isOneOf(INTERVIEWER_TYPES, r.type) ? r.type : base.type,
    tone: isOneOf(TONES, r.tone) ? r.tone : base.tone,
    voice: isOneOf(
      VOICES.map((v) => v.id),
      r.voice,
    )
      ? (r.voice as VoiceId)
      : base.voice,
    description: typeof r.description === "string" ? r.description : "",
    persona: typeof r.persona === "string" ? r.persona : "",
    topics: asStrings(r.topics),
    phases: {
      intro: asNumber(phases.intro, DEFAULT_PHASES.intro),
      main: asNumber(phases.main, DEFAULT_PHASES.main),
      questions: asNumber(phases.questions, DEFAULT_PHASES.questions),
      closing: asNumber(phases.closing, DEFAULT_PHASES.closing),
    },
    criteria,
    extraInstruction: typeof r.extraInstruction === "string" ? r.extraInstruction : "",
    requirements,
    questionCount: asNumber(r.questionCount, DEFAULT_QUESTION_COUNT) || DEFAULT_QUESTION_COUNT,
  };
}

export function serializeSkillDefinition(def: SkillDefinition): string {
  return JSON.stringify(def);
}

/** 画面で扱いやすい形にしたスキル(API の Skill + 定義)。 */
export type SkillView = {
  id: string;
  name: string;
  kind: Skill["kind"];
  definition: SkillDefinition;
  minutes: number;
};

export function toSkillView(skill: Skill): SkillView {
  const definition = parseSkillDefinition(skill.body);
  return {
    id: skill.id,
    name: skill.name,
    kind: skill.kind,
    definition,
    minutes: totalMinutes(definition.phases),
  };
}

// ---- 編集フォーム ----

export type SkillForm = {
  name: string;
  type: InterviewerType;
  tone: Tone;
  voice: VoiceId;
  topics: string[];
  phases: SkillPhases;
  criteria: SkillCriterion[];
  extraInstruction: string;
  /** フォームに無い項目は元の定義を引き継ぐ */
  base: SkillDefinition;
};

export function formFromSkill(skill: Skill | null, duplicate: boolean): SkillForm {
  if (!skill) {
    const def = defaultDefinition();
    return { name: "", ...pickForm(def), base: def };
  }
  const def = parseSkillDefinition(skill.body);
  return {
    name: duplicate ? `${skill.name}(複製)` : skill.name,
    ...pickForm(def),
    base: def,
  };
}

function pickForm(def: SkillDefinition) {
  return {
    type: def.type,
    tone: def.tone,
    voice: def.voice,
    topics: [...def.topics],
    phases: { ...def.phases },
    // 旧形式の本文など、評価基準を読めないスキルでも編集できるよう既定の基準を使う
    criteria: (def.criteria.length > 0 ? def.criteria : defaultDefinition().criteria).map((c) => ({
      ...c,
    })),
    extraInstruction: def.extraInstruction,
  };
}

export function definitionFromForm(form: SkillForm): SkillDefinition {
  return {
    ...form.base,
    type: form.type,
    tone: form.tone,
    voice: form.voice,
    topics: form.topics,
    phases: form.phases,
    criteria: form.criteria,
    extraInstruction: form.extraInstruction,
    persona: buildPersona(form.type, form.tone),
    description: buildDescription(form.topics),
  };
}

/** 保存前の検証。問題があればメッセージを返す(無ければ null)。 */
export function validateSkillForm(form: SkillForm): string | null {
  if (form.name.trim() === "") return "スキル名を入力してください。";
  if (form.name.trim().length > 100) return "スキル名は 100 文字以内で入力してください。";
  const total = totalWeight(form.criteria);
  if (!isWeightTotalValid(total)) {
    return `評価基準の重みの合計が ${total}% です。${WEIGHT_TOTAL}% になるよう調整してください。`;
  }
  if (totalMinutes(form.phases) <= 0) return "想定時間を 1 分以上にしてください。";
  return null;
}

/** 自作スキルの slug(openapi: ^[a-z0-9]+(-[a-z0-9]+)*$)。名前は日本語が多いため乱数で作る。 */
export function newCustomSlug(random: string): string {
  const id = random
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 8);
  return `custom-${id || "skill"}`;
}

/** 質問の観点を追加する(空白・重複は無視)。 */
export function addTopic(topics: ReadonlyArray<string>, topic: string): string[] {
  const t = topic.trim();
  if (t === "" || topics.includes(t)) return [...topics];
  return [...topics, t];
}
