import { describe, expect, it } from "vitest";
import type { Profile } from "./api/types";
import {
  blankWorkHistory,
  educationToText,
  formFromProfile,
  formatPeriod,
  inputFromForm,
  isFormBlank,
  parsePeriod,
  removeWorkHistory,
  updateWorkHistory,
} from "./profile";

const profile: Profile = {
  id: "p",
  workHistory: [
    {
      company: "株式会社サンプル",
      role: "バックエンドエンジニア",
      from: "2019-04",
      to: null,
      achievements: ["決済基盤の移行を主導した", "障害対応を短縮した"],
    },
  ],
  skills: ["Go", "PostgreSQL"],
  education: [{ school: "サンプル大学", field: "情報工学", graduatedOn: "2019-03" }],
  target: { company: "株式会社ターゲット", role: "テックリード", jobSummary: "決済基盤" },
  selfPr: "小さく作って早く検証します。",
  createdAt: "2026-12-05T01:00:00Z",
  updatedAt: "2026-12-05T01:00:00Z",
};

describe("parsePeriod", () => {
  it.each([
    { name: "現在まで", input: "2020/04 - 現在", want: { from: "2020-04", to: null } },
    {
      name: "ハイフン区切りの年月",
      input: "2019-04 〜 2022-03",
      want: { from: "2019-04", to: "2022-03" },
    },
    { name: "開始だけは在籍中", input: "2020/4", want: { from: "2020-04", to: null } },
    { name: "空は指定なし", input: "  ", want: {} },
    { name: "終了が開始より前は不正", input: "2022/04 - 2020/03", want: null },
    { name: "13 月は不正", input: "2020/13", want: null },
    { name: "形式が違う", input: "去年から", want: null },
  ])("$name", ({ input, want }) => {
    expect(parsePeriod(input)).toEqual(want);
  });
});

describe("formatPeriod", () => {
  it.each([
    { name: "在籍中", from: "2020-04", to: null, want: "2020/04 - 現在" },
    { name: "終了あり", from: "2019-04", to: "2022-03", want: "2019/04 - 2022/03" },
    { name: "開始なしは空", from: undefined, to: null, want: "" },
  ])("$name", ({ from, to, want }) => {
    expect(formatPeriod(from, to)).toBe(want);
  });

  it("parsePeriod と往復できる", () => {
    expect(parsePeriod(formatPeriod("2019-04", "2022-03"))).toEqual({
      from: "2019-04",
      to: "2022-03",
    });
  });
});

describe("formFromProfile", () => {
  it("未入力なら空の職歴 1 件を持つ", () => {
    const f = formFromProfile(null);
    expect(f.workHistory).toHaveLength(1);
    expect(f.targetCompany).toBe("");
  });

  it("プロフィールを入力欄の形にする", () => {
    const f = formFromProfile(profile);
    expect(f).toMatchObject({
      targetCompany: "株式会社ターゲット",
      skills: "Go, PostgreSQL",
      education: "サンプル大学 情報工学",
    });
    expect(f.workHistory[0]).toMatchObject({
      period: "2019/04 - 現在",
      achievements: "決済基盤の移行を主導した\n障害対応を短縮した",
    });
  });
});

describe("inputFromForm", () => {
  it("往復しても内容が変わらない(学歴の卒業年月も保つ)", () => {
    const r = inputFromForm(formFromProfile(profile), profile);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.education).toEqual(profile.education);
    expect(r.input.workHistory).toEqual(profile.workHistory);
    expect(r.input.skills).toEqual(["Go", "PostgreSQL"]);
    expect(r.input.target.company).toBe("株式会社ターゲット");
  });

  it("学歴を書き換えたら新しい内容にする", () => {
    const f = formFromProfile(profile);
    f.education = "別の大学";
    const r = inputFromForm(f, profile);
    expect(r.ok && r.input.education).toEqual([{ school: "別の大学" }]);
  });

  it("空の職歴行は送らない・スキルは区切りを整える", () => {
    const f = formFromProfile(null);
    f.skills = " Go ,, TypeScript、SQL ";
    const r = inputFromForm(f, null);
    expect(r.ok && r.input.workHistory).toEqual([]);
    expect(r.ok && r.input.skills).toEqual(["Go", "TypeScript", "SQL"]);
  });

  it.each([
    {
      name: "会社名だけの職歴",
      mutate: (f: ReturnType<typeof formFromProfile>) => {
        f.workHistory[0].company = "A社";
      },
      want: "職歴 1 件目は、会社名と役割を入力してください。",
    },
    {
      name: "期間の形式が不正",
      mutate: (f: ReturnType<typeof formFromProfile>) => {
        f.workHistory[0] = { ...f.workHistory[0], company: "A", role: "B", period: "去年" };
      },
      want: "職歴 1 件目の期間は「2020/04 - 現在」のように入力してください。",
    },
    {
      name: "自己 PR が長すぎる",
      mutate: (f: ReturnType<typeof formFromProfile>) => {
        f.selfPr = "あ".repeat(4001);
      },
      want: "自己 PR は 4000 文字以内で入力してください。",
    },
  ])("検証エラー: $name", ({ mutate, want }) => {
    const f = formFromProfile(null);
    mutate(f);
    const r = inputFromForm(f, null);
    expect(r).toEqual({ ok: false, message: want });
  });
});

describe("職歴の更新・削除", () => {
  it("キーで 1 件だけ更新する", () => {
    const a = blankWorkHistory();
    const b = blankWorkHistory();
    const out = updateWorkHistory([a, b], b.key, { company: "B社" });
    expect(out[0].company).toBe("");
    expect(out[1].company).toBe("B社");
  });

  it("最後の 1 件を消すと空の行が残る", () => {
    const a = blankWorkHistory();
    const out = removeWorkHistory([a], a.key);
    expect(out).toHaveLength(1);
    expect(out[0].key).not.toBe(a.key);
  });

  it("学歴の表示", () => {
    expect(educationToText([])).toBe("");
    expect(educationToText([{ school: "X" }])).toBe("X");
  });
});

describe("isFormBlank", () => {
  it("空のフォームは true、どこかに入力があれば false", () => {
    expect(isFormBlank(formFromProfile(null))).toBe(true);
    const f = formFromProfile(null);
    expect(isFormBlank({ ...f, selfPr: "  " })).toBe(true);
    expect(isFormBlank({ ...f, skills: "Go" })).toBe(false);
    expect(isFormBlank({ ...f, workHistory: [{ ...f.workHistory[0], company: "A社" }] })).toBe(
      false,
    );
  });
});
