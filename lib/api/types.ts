// docs/api/openapi.yaml のスキーマに対応する型。食い違ったら openapi.yaml を正とする。

export type ApiErrorCode =
  | "invalid_request"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "unprocessable"
  | "upstream_error"
  | "unavailable"
  | "internal_error";

export type ApiErrorBody = { code: ApiErrorCode; message: string };

export type SessionStatus = "active" | "completed" | "aborted";
export type SkillKind = "standard" | "custom";
export type ProfileScope = "workHistory" | "skills" | "education" | "target" | "selfPr";
export type Speaker = "interviewer" | "candidate";

export type WorkHistoryItem = {
  company: string;
  role: string;
  /** YYYY-MM */
  from?: string;
  /** YYYY-MM。在籍中は null */
  to?: string | null;
  achievements?: string[];
};

export type EducationItem = { school: string; field?: string; graduatedOn?: string };

export type Target = { company?: string; role?: string; jobSummary?: string };

export type ProfileInput = {
  workHistory: WorkHistoryItem[];
  skills: string[];
  education: EducationItem[];
  target: Target;
  selfPr: string;
};

export type Profile = ProfileInput & { id: string; createdAt: string; updatedAt: string };

/** 録音の保存先(F-12)。アップロード URL は短時間だけ有効 */
export type CreateRecordingResponse = {
  id: string;
  uploadUrl: string;
  contentType: string;
  expiresAt: string;
};
export type Recording = { url: string; contentType: string; expiresAt: string };

/** 応募書類のファイル(F-11)。data は base64 */
export type ImportProfileRequest = { mimeType: string; data: string };

export type Skill = {
  id: string;
  slug: string;
  version: number;
  kind: SkillKind;
  name: string;
  /** スキル定義の本文。形式は lib/skill-definition.ts(仕様 §6.3 が確定するまでの暫定) */
  body: string;
  createdAt: string;
};

export type CreateSkillRequest = { slug: string; name: string; body: string };

/** スキルのエクスポート/インポート(F-13)のファイル。 */
export type SkillExport = {
  format: "interview-skills";
  version: 1;
  exportedAt?: string;
  skills: CreateSkillRequest[];
};
export type ImportSkillsResult = {
  created: number;
  updated: number;
  unchanged: number;
  /** 標準スキルと同じ slug のため取り込まなかったもの */
  skipped: string[];
};
export type UpdateSkillRequest = { name: string; body: string };

export type CreateSessionRequest = { skillId: string; profileScope?: ProfileScope[] };
export type CreateSessionResponse = {
  sessionId: string;
  token: string;
  model: string;
  expiresAt: string;
};

export type Session = {
  id: string;
  skillId: string;
  model: string;
  status: SessionStatus;
  startedAt: string;
  endedAt: string | null;
};

export type SessionList = { items: Session[]; nextCursor: string | null };

export type SessionUsage = {
  sessionId: string;
  startedAt: string;
  status: SessionStatus;
  durationSeconds: number;
};
/** unlimited=月間上限が未設定 / warning=上限×alertRatio 以上 / exceeded=上限以上 */
export type UsageStatus = "unlimited" | "ok" | "warning" | "exceeded";
export type Usage = {
  /** YYYY-MM(JST) */
  month: string;
  timezone: "Asia/Tokyo";
  sessionCount: number;
  totalSeconds: number;
  sessions: SessionUsage[];
  /** 上限は未決定(仕様 §9 Q4 / Q10)のため、未設定なら null */
  limits: {
    maxSessionSeconds: number | null;
    monthlyLimitSeconds: number | null;
    alertRatio: number;
  };
  status: UsageStatus;
};

export type TranscriptTurn = { seq: number; speaker: Speaker; text: string; spokenAt: string };

export type SaveTranscriptRequest = {
  status: "completed" | "aborted";
  endedAt: string;
  turns: TranscriptTurn[];
};

/** 評価生成の本文。保存済みの文字起こしが無いとき(保存しない設定)だけ、メモリ上の文字起こしを渡す。保存はされない。 */
export type CreateEvaluationRequest = {
  turns: TranscriptTurn[];
};

export type EvaluationScore = {
  criterion: string;
  score: number;
  maxScore: number;
  comment: string;
};

export type Evaluation = {
  id: string;
  sessionId: string;
  scores: EvaluationScore[];
  summary: string;
  method: string;
  createdAt: string;
};

export type SessionDetail = Session & {
  transcript: TranscriptTurn[];
  evaluation: Evaluation | null;
};
