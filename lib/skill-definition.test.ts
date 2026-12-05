import { describe, expect, it } from "vitest";
import type { Skill } from "./api/types";
import {
  addTopic,
  buildDescription,
  buildPersona,
  defaultDefinition,
  definitionFromForm,
  formFromSkill,
  formatRequirements,
  newCustomSlug,
  parseSkillDefinition,
  serializeSkillDefinition,
  totalMinutes,
  validateSkillForm,
} from "./skill-definition";

const skill = (body: string, name = "人事面接"): Skill => ({
  id: "s1",
  slug: "hr",
  version: 1,
  kind: "standard",
  name,
  body,
  createdAt: "2026-12-01T00:00:00Z",
});

describe("parseSkillDefinition", () => {
  it("serialize した定義を読み戻せる", () => {
    const def = { ...defaultDefinition(), topics: ["志望動機"], extraInstruction: "深掘りする" };
    expect(parseSkillDefinition(serializeSkillDefinition(def))).toEqual(def);
  });

  it.each([
    { name: "JSON でない旧形式の本文", body: "# 人事面接\n志望動機を確認する。" },
    { name: "配列", body: "[]" },
    { name: "null", body: "null" },
  ])("$name でも落ちず、評価基準は空で返す", ({ body }) => {
    const def = parseSkillDefinition(body);
    expect(def.criteria).toEqual([]);
    expect(def.phases).toEqual({ intro: 2, main: 14, questions: 3, closing: 1 });
  });

  it("不正な値は既定値で補い、不正な要素は捨てる", () => {
    const def = parseSkillDefinition(
      JSON.stringify({
        type: "存在しない",
        tone: "厳しめ",
        topics: ["a", 1, ""],
        phases: { intro: -1, main: "x", questions: 5 },
        criteria: [{ name: "x", weight: 40 }, { weight: 1 }, null],
        requirements: [{ scope: "target", required: true }, { scope: "nope" }],
        questionCount: 0,
      }),
    );
    expect(def.type).toBe("人事担当");
    expect(def.tone).toBe("厳しめ");
    expect(def.topics).toEqual(["a"]);
    expect(def.phases).toEqual({ intro: 2, main: 14, questions: 5, closing: 1 });
    expect(def.criteria).toEqual([{ id: "c1", name: "x", weight: 40 }]);
    expect(def.requirements).toEqual([{ scope: "target", required: true }]);
    expect(def.questionCount).toBe(8);
  });
});

describe("totalMinutes / formatRequirements", () => {
  it("想定時間は 4 区間の合計", () => {
    expect(totalMinutes({ intro: 2, main: 14, questions: 3, closing: 1 })).toBe(20);
  });

  it.each([
    {
      name: "必須を括弧で示す",
      input: [
        { scope: "target", required: true },
        { scope: "workHistory", required: false },
      ] as const,
      want: "志望先(必須)・職歴",
    },
    { name: "空は「なし」", input: [], want: "なし" },
  ])("$name", ({ input, want }) => {
    expect(formatRequirements(input)).toBe(want);
  });
});

describe("buildPersona / buildDescription", () => {
  it("口調と面接官タイプから人物像を作る", () => {
    expect(buildPersona("技術面接官", "フラット")).toBe("フラットな口調の技術面接官。");
  });

  it("観点は先頭 3 つまでを説明に使う", () => {
    expect(buildDescription(["a", "b", "c", "d"])).toBe("a・b・cを中心にした面接。");
    expect(buildDescription([])).toBe("質問の観点が未設定のスキル。");
  });
});

describe("formFromSkill / definitionFromForm", () => {
  it("複製は名前に(複製)を付け、定義を引き継ぐ", () => {
    const def = { ...defaultDefinition(), topics: ["志望動機"] };
    const form = formFromSkill(skill(serializeSkillDefinition(def)), true);
    expect(form.name).toBe("人事面接(複製)");
    expect(form.topics).toEqual(["志望動機"]);
  });

  it("フォームに無い項目(必要なプロフィール等)は元の定義を保つ", () => {
    const def = {
      ...defaultDefinition(),
      requirements: [{ scope: "workHistory" as const, required: true }],
    };
    const form = formFromSkill(skill(serializeSkillDefinition(def)), false);
    form.tone = "厳しめ";
    const out = definitionFromForm(form);
    expect(out.requirements).toEqual(def.requirements);
    expect(out.persona).toBe("厳しめな口調の人事担当。");
  });
});

describe("formFromSkill(旧形式の本文)", () => {
  it("評価基準を読めなくても、既定の評価基準で編集を始められる", () => {
    const form = formFromSkill(skill("# 旧形式"), false);
    expect(form.criteria).toHaveLength(4);
    expect(validateSkillForm({ ...form, name: "x" })).toBeNull();
  });
});

describe("validateSkillForm", () => {
  const valid = () => formFromSkill(null, false);

  it.each([
    {
      name: "名前が空",
      mutate: (f: ReturnType<typeof valid>) => {
        f.name = " ";
      },
      want: "スキル名を入力してください。",
    },
    {
      name: "名前が長すぎる",
      mutate: (f: ReturnType<typeof valid>) => {
        f.name = "あ".repeat(101);
      },
      want: "スキル名は 100 文字以内で入力してください。",
    },
    {
      name: "重みの合計が 110%",
      mutate: (f: ReturnType<typeof valid>) => {
        f.name = "x";
        f.criteria[0].weight = 40;
      },
      want: "評価基準の重みの合計が 110% です。100% になるよう調整してください。",
    },
    {
      name: "想定時間が 0 分",
      mutate: (f: ReturnType<typeof valid>) => {
        f.name = "x";
        f.phases = { intro: 0, main: 0, questions: 0, closing: 0 };
      },
      want: "想定時間を 1 分以上にしてください。",
    },
  ])("$name はメッセージを返す", ({ mutate, want }) => {
    const f = valid();
    mutate(f);
    expect(validateSkillForm(f)).toBe(want);
  });

  it("正しいフォームは null", () => {
    const f = valid();
    f.name = "自作スキル";
    expect(validateSkillForm(f)).toBeNull();
  });
});

describe("newCustomSlug / addTopic", () => {
  it("slug は openapi のパターンに合う", () => {
    expect(newCustomSlug("A1B2-C3D4-xxxx")).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(newCustomSlug("---")).toBe("custom-skill");
  });

  it.each([
    { name: "追加する", topics: ["a"], input: " b ", want: ["a", "b"] },
    { name: "空白だけは無視", topics: ["a"], input: "  ", want: ["a"] },
    { name: "重複は無視", topics: ["a"], input: "a", want: ["a"] },
  ])("観点: $name", ({ topics, input, want }) => {
    expect(addTopic(topics, input)).toEqual(want);
  });
});

describe("標準スキル(internal/skill/standard)", () => {
  const files = import.meta.glob("../internal/skill/standard/*.json", { eager: true }) as Record<
    string,
    { default: { name: string; definition: unknown } }
  >;

  it("3 種が同梱されている", () => {
    expect(Object.keys(files)).toHaveLength(3);
  });

  it.each(Object.entries(files))("%s は画面の定義として読め、保存前の検証を通る", (_, file) => {
    const { name, definition } = file.default;
    const body = JSON.stringify(definition);
    const form = formFromSkill(skill(body, name), false);
    expect(validateSkillForm(form)).toBeNull();
    expect(parseSkillDefinition(body)).toEqual(definition);
  });
});
