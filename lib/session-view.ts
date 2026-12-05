import type {
  Evaluation,
  EvaluationScore,
  Session,
  SessionDetail,
  TranscriptTurn,
} from "./api/types";
import { SCORE_MAX } from "./score";

const JST = "Asia/Tokyo";

/** 評価の総合点(各基準を 5 点満点に正規化した平均)。評価が無い・基準が無いときは null。 */
export function averageScore(evaluation: Evaluation | null): number | null {
  const scores = evaluation?.scores ?? [];
  if (scores.length === 0) return null;
  const sum = scores.reduce((acc, s) => acc + normalizeScore(s), 0);
  return sum / scores.length;
}

/** 1 つの基準の点を 5 点満点にする。 */
export function normalizeScore(s: Pick<EvaluationScore, "score" | "maxScore">): number {
  if (s.maxScore <= 0) return 0;
  return (s.score / s.maxScore) * SCORE_MAX;
}

/** 4.0 以上を「良かった点」、未満を「改善点」とする。 */
export const GOOD_SCORE_THRESHOLD = 4;

export type Verdict = "good" | "improve";

export function verdictOf(score: number): Verdict {
  return score >= GOOD_SCORE_THRESHOLD ? "good" : "improve";
}

export const VERDICT_LABELS: Record<Verdict, string> = { good: "良かった点", improve: "改善点" };

export type CriterionView = {
  name: string;
  score: number;
  verdict: Verdict;
  verdictLabel: string;
  note: string;
};

export function criterionViews(evaluation: Evaluation): CriterionView[] {
  return evaluation.scores.map((s) => {
    const score = normalizeScore(s);
    const verdict = verdictOf(score);
    return {
      name: s.criterion,
      score,
      verdict,
      verdictLabel: VERDICT_LABELS[verdict],
      note: s.comment,
    };
  });
}

/** 開始から終了までの秒数。終了していなければ null。 */
export function durationSeconds(session: Pick<Session, "startedAt" | "endedAt">): number | null {
  if (!session.endedAt) return null;
  const ms = Date.parse(session.endedAt) - Date.parse(session.startedAt);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null;
}

/** 例: 19分42秒。不明なら「—」。 */
export function formatDurationJa(seconds: number | null): string {
  if (seconds === null) return "—";
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, "0")}秒`;
}

function jstParts(iso: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: JST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

/** 例: 2026/12/05 19:30(日本時間)。 */
export function formatSessionDate(iso: string): string {
  const p = jstParts(iso);
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

export type SessionSummary = {
  id: string;
  skillId: string;
  skillName: string;
  date: string;
  duration: string;
  /** 評価が無いセッションは null */
  score: number | null;
  status: Session["status"];
};

export function toSessionSummary(
  session: Session,
  skillName: string,
  evaluation: Evaluation | null,
): SessionSummary {
  return {
    id: session.id,
    skillId: session.skillId,
    skillName,
    date: formatSessionDate(session.startedAt),
    duration: formatDurationJa(durationSeconds(session)),
    score: averageScore(evaluation),
    status: session.status,
  };
}

/** スキル ID で絞り込む。null は「すべて」。 */
export function filterBySkill<T extends { skillId: string }>(
  rows: ReadonlyArray<T>,
  skillId: string | null,
): T[] {
  return skillId ? rows.filter((r) => r.skillId === skillId) : [...rows];
}

export type TranscriptMessage = { id: string; speaker: "interviewer" | "user"; text: string };

/** 文字起こしを表示用の吹き出しにする(seq 順)。 */
export function toTranscriptMessages(turns: ReadonlyArray<TranscriptTurn>): TranscriptMessage[] {
  return [...turns]
    .sort((a, b) => a.seq - b.seq)
    .map((t) => ({
      id: String(t.seq),
      speaker: t.speaker === "interviewer" ? "interviewer" : "user",
      text: t.text,
    }));
}

export type SkillFilterOption = { id: string; name: string };

/** 履歴の絞り込み候補(出てくるスキルを重複なく、初出の順に)。 */
export function skillFilterOptions(rows: ReadonlyArray<SessionSummary>): SkillFilterOption[] {
  const seen = new Map<string, string>();
  for (const r of rows) if (!seen.has(r.skillId)) seen.set(r.skillId, r.skillName);
  return [...seen].map(([id, name]) => ({ id, name }));
}

/** 振り返り画面の見出し下に出す文言(例: 人事面接 ・ 2026/12/05 19:30 ・ 19分42秒)。 */
export function reviewSubtitle(skillName: string, detail: SessionDetail): string {
  return `${skillName} ・ ${formatSessionDate(detail.startedAt)} ・ ${formatDurationJa(durationSeconds(detail))}`;
}
