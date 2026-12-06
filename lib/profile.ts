import type { EducationItem, Profile, ProfileInput, WorkHistoryItem } from "./api/types";

export const SELF_PR_MAX_LENGTH = 4000;

export type WorkHistoryForm = {
  /** 一覧の同一性のための画面内 ID(送信しない) */
  key: number;
  company: string;
  /** 例: 2020/04 - 現在 */
  period: string;
  role: string;
  /** 1 行 1 件 */
  achievements: string;
};

export type ProfileForm = {
  targetCompany: string;
  targetRole: string;
  jobSummary: string;
  workHistory: WorkHistoryForm[];
  /** カンマ区切り */
  skills: string;
  education: string;
  selfPr: string;
};

let nextKey = 1;
export function blankWorkHistory(): WorkHistoryForm {
  return { key: nextKey++, company: "", period: "", role: "", achievements: "" };
}

const PERIOD = /^(\d{4})[/-](\d{1,2})(?:\s*[-–〜~ー]\s*(?:(現在|在籍中)|(\d{4})[/-](\d{1,2})))?$/;

const ym = (y: string, m: string) => `${y}-${m.padStart(2, "0")}`;

export type Period = { from?: string; to?: string | null };

/** 「2020/04 - 現在」「2019-04 〜 2022-03」を from / to にする。形式が不正なら null。空文字は {}。 */
export function parsePeriod(text: string): Period | null {
  const t = text.trim();
  if (t === "") return {};
  const m = PERIOD.exec(t);
  if (!m) return null;
  const [, fy, fm, current, ty, tm] = m;
  const month = Number(fm);
  if (month < 1 || month > 12) return null;
  const from = ym(fy, fm);
  if (current) return { from, to: null };
  if (ty && tm) {
    if (Number(tm) < 1 || Number(tm) > 12) return null;
    const to = ym(ty, tm);
    return to < from ? null : { from, to };
  }
  // 終了を書いていない場合は在籍中とみなす
  return { from, to: null };
}

const slash = (v: string) => v.replace("-", "/");

/** from / to を「2020/04 - 現在」の表示にする。 */
export function formatPeriod(from?: string, to?: string | null): string {
  if (!from) return "";
  return `${slash(from)} - ${to ? slash(to) : "現在"}`;
}

export function educationToText(education: ReadonlyArray<EducationItem>): string {
  const first = education[0];
  if (!first) return "";
  return first.field ? `${first.school} ${first.field}` : first.school;
}

export function formFromProfile(profile: Profile | null): ProfileForm {
  if (!profile) {
    return {
      targetCompany: "",
      targetRole: "",
      jobSummary: "",
      workHistory: [blankWorkHistory()],
      skills: "",
      education: "",
      selfPr: "",
    };
  }
  return {
    targetCompany: profile.target.company ?? "",
    targetRole: profile.target.role ?? "",
    jobSummary: profile.target.jobSummary ?? "",
    workHistory:
      profile.workHistory.length > 0
        ? profile.workHistory.map((w) => ({
            key: nextKey++,
            company: w.company,
            period: formatPeriod(w.from, w.to),
            role: w.role,
            achievements: (w.achievements ?? []).join("\n"),
          }))
        : [blankWorkHistory()],
    skills: profile.skills.join(", "),
    education: educationToText(profile.education),
    selfPr: profile.selfPr,
  };
}

const isBlankWork = (w: WorkHistoryForm) =>
  [w.company, w.period, w.role, w.achievements].every((v) => v.trim() === "");

export type ProfileValidation = { ok: true; input: ProfileInput } | { ok: false; message: string };

/**
 * フォームを検証して API の入力にする。
 * 学歴は 1 行の入力欄のため、表示と同じ文字列のままなら元の学歴(学部・卒業年月を含む)を保つ。
 */
export function inputFromForm(form: ProfileForm, original: Profile | null): ProfileValidation {
  if (form.selfPr.length > SELF_PR_MAX_LENGTH) {
    return { ok: false, message: `自己 PR は ${SELF_PR_MAX_LENGTH} 文字以内で入力してください。` };
  }

  const workHistory: WorkHistoryItem[] = [];
  for (const [i, w] of form.workHistory.entries()) {
    if (isBlankWork(w)) continue;
    const label = `職歴 ${i + 1} 件目`;
    if (w.company.trim() === "" || w.role.trim() === "") {
      return { ok: false, message: `${label}は、会社名と役割を入力してください。` };
    }
    const period = parsePeriod(w.period);
    if (!period) {
      return {
        ok: false,
        message: `${label}の期間は「2020/04 - 現在」のように入力してください。`,
      };
    }
    const achievements = w.achievements
      .split("\n")
      .map((a) => a.trim())
      .filter((a) => a !== "");
    workHistory.push({
      company: w.company.trim(),
      role: w.role.trim(),
      ...period,
      achievements,
    });
  }

  const education = form.education.trim();
  const keepOriginal = original && education === educationToText(original.education);

  return {
    ok: true,
    input: {
      workHistory,
      skills: form.skills
        .split(/[,、]/)
        .map((s) => s.trim())
        .filter((s) => s !== ""),
      education: keepOriginal
        ? original.education
        : education === ""
          ? []
          : [{ school: education }],
      target: {
        company: form.targetCompany.trim(),
        role: form.targetRole.trim(),
        jobSummary: form.jobSummary.trim(),
      },
      selfPr: form.selfPr,
    },
  };
}

export function updateWorkHistory(
  list: ReadonlyArray<WorkHistoryForm>,
  key: number,
  patch: Partial<Omit<WorkHistoryForm, "key">>,
): WorkHistoryForm[] {
  return list.map((w) => (w.key === key ? { ...w, ...patch } : w));
}

/** 最後の 1 件は消さずに空にする(入力欄が無くなるのを避ける)。 */
export function removeWorkHistory(
  list: ReadonlyArray<WorkHistoryForm>,
  key: number,
): WorkHistoryForm[] {
  const rest = list.filter((w) => w.key !== key);
  return rest.length > 0 ? rest : [blankWorkHistory()];
}

/** フォームに何も入力されていないか(書類の取り込みで置き換えても失うものが無いか)。 */
export function isFormBlank(form: ProfileForm): boolean {
  return (
    [
      form.targetCompany,
      form.targetRole,
      form.jobSummary,
      form.skills,
      form.education,
      form.selfPr,
    ].every((v) => v.trim() === "") && form.workHistory.every(isBlankWork)
  );
}
