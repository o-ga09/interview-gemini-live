// docs/api/openapi.yaml に沿った MSW ハンドラ(状態はメモリ上。resetMockState() で初期化)。
// ブラウザ(mocks/browser.ts)とテスト(mocks/node.ts)で共有する。
import { http, HttpResponse } from "msw";
import { parseSkillDefinition } from "../lib/skill-definition";
import {
  EVALUATION,
  PROFILE,
  SESSION_COMPLETED,
  SKILL_STANDARD_HR,
  SKILL_STANDARD_TECH,
  TRANSCRIPT,
} from "./fixtures";

type Json = Record<string, unknown>;

type ErrorCode =
  | "invalid_request"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "unprocessable"
  | "upstream_error"
  | "internal_error";

const MESSAGES: Record<ErrorCode, string> = {
  invalid_request: "リクエストが不正です。",
  forbidden: "標準スキルは変更できません。",
  not_found: "指定されたリソースが見つかりません。",
  conflict: "リソースが競合しています。",
  unprocessable: "処理できません。",
  upstream_error: "外部サービスの呼び出しに失敗しました。",
  internal_error: "サーバーでエラーが発生しました。",
};

const STATUS: Record<ErrorCode, number> = {
  invalid_request: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unprocessable: 422,
  upstream_error: 502,
  internal_error: 500,
};

function fail(code: ErrorCode, message = MESSAGES[code]) {
  return HttpResponse.json({ code, message }, { status: STATUS[code] });
}

export interface State {
  profile: Json | null;
  skills: Json[];
  sessions: Json[];
  transcripts: Map<string, Json[]>;
  evaluations: Map<string, Json>;
  /** セッション ID → 録音(uploaded はアップロード完了後) */
  recordings: Map<
    string,
    { id: string; contentType: string; uploaded: boolean; expiresAt: string }
  >;
}

/** 録音の保存期限(保存期間の既定 180 日後)。 */
const expiresAt = () => new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

/** 1 秒の無音の WAV(再生欄の表示確認用)。 */
const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

function initialState(): State {
  return {
    profile: { ...PROFILE },
    skills: [{ ...SKILL_STANDARD_HR }, { ...SKILL_STANDARD_TECH }],
    sessions: [{ ...SESSION_COMPLETED }],
    transcripts: new Map([[SESSION_COMPLETED.id, TRANSCRIPT.map((t) => ({ ...t }))]]),
    evaluations: new Map([[SESSION_COMPLETED.id, { ...EVALUATION }]]),
    recordings: new Map([
      [
        SESSION_COMPLETED.id,
        {
          id: "00000000-0000-4000-8000-0000000000aa",
          contentType: "audio/webm",
          uploaded: true,
          expiresAt: expiresAt(),
        },
      ],
    ]),
  };
}

let state = initialState();

export function resetMockState() {
  state = initialState();
}

/** 初期状態の一部を差し替える(画面確認用のデモデータの投入に使う)。 */
export function seedMockState(seed: Partial<State>) {
  state = { ...initialState(), ...seed };
}

const now = () => new Date().toISOString();

/** 月(YYYY-MM)は JST で区切る(Go 側の GET /api/usage と同じ) */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const monthOf = (iso: string) =>
  new Date(Date.parse(iso) + JST_OFFSET_MS).toISOString().slice(0, 7);
const currentMonth = () => monthOf(now());

/** 本番の推奨値(SESSION_MAX_MINUTES=30 / MONTHLY_LIMIT_MINUTES=300 / MONTHLY_ALERT_RATIO=0.8。ADR-0015) */
const USAGE_MAX_SESSION_SECONDS = 30 * 60;
const USAGE_MONTHLY_LIMIT_SECONDS = 300 * 60;
const USAGE_ALERT_RATIO = 0.8;
const usageStatus = (totalSeconds: number) =>
  totalSeconds >= USAGE_MONTHLY_LIMIT_SECONDS
    ? "exceeded"
    : totalSeconds >= USAGE_MONTHLY_LIMIT_SECONDS * USAGE_ALERT_RATIO
      ? "warning"
      : "ok";
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function readJson(request: Request): Promise<Json | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Json) : null;
  } catch {
    return null;
  }
}

const isNonEmpty = (v: unknown): v is string => typeof v === "string" && v.length > 0;

export const handlers = [
  http.get("*/api/health", () => HttpResponse.json({ status: "ok" })),

  // ---- sessions ----
  http.post("*/api/sessions", async ({ request }) => {
    const body = await readJson(request);
    if (!body || !isNonEmpty(body.skillId)) return fail("invalid_request", "skillId は必須です。");
    const skill = state.skills.find((s) => s.id === body.skillId);
    if (!skill) return fail("not_found", "指定されたスキルが見つかりません。");
    const wantsProfile = !Array.isArray(body.profileScope) || body.profileScope.length > 0;
    if (wantsProfile && !state.profile) {
      return fail("unprocessable", "プロフィールが未入力です。");
    }
    const id = crypto.randomUUID();
    const session = {
      id,
      skillId: skill.id,
      model: "gemini-3.8-live",
      status: "active",
      startedAt: now(),
      endedAt: null,
    };
    state.sessions.unshift(session);
    return HttpResponse.json(
      {
        sessionId: id,
        token: `v1.${id}.mock-ticket`,
        model: session.model,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      },
      { status: 201 },
    );
  }),

  http.get("*/api/sessions", ({ request }) => {
    const url = new URL(request.url);
    const limitParam = url.searchParams.get("limit");
    const limit = limitParam === null ? 20 : Number(limitParam);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return fail("invalid_request", "limit は 1〜100 の整数で指定してください。");
    }
    const offset = Number(url.searchParams.get("cursor") ?? "0");
    if (!Number.isInteger(offset) || offset < 0)
      return fail("invalid_request", "cursor が不正です。");
    const items = state.sessions.slice(offset, offset + limit);
    const next = offset + limit;
    return HttpResponse.json({
      items,
      nextCursor: next < state.sessions.length ? String(next) : null,
    });
  }),

  http.get("*/api/sessions/:id", ({ params }) => {
    const session = state.sessions.find((s) => s.id === params.id);
    if (!session) return fail("not_found");
    return HttpResponse.json({
      ...session,
      transcript: state.transcripts.get(session.id as string) ?? [],
      evaluation: state.evaluations.get(session.id as string) ?? null,
    });
  }),

  http.delete("*/api/sessions/:id", ({ params }) => {
    const idx = state.sessions.findIndex((s) => s.id === params.id);
    if (idx < 0) return fail("not_found");
    state.sessions.splice(idx, 1);
    state.transcripts.delete(params.id as string);
    state.evaluations.delete(params.id as string);
    state.recordings.delete(params.id as string);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post("*/api/sessions/:id/transcript", async ({ params, request }) => {
    const session = state.sessions.find((s) => s.id === params.id);
    if (!session) return fail("not_found");
    const body = await readJson(request);
    if (
      !body ||
      (body.status !== "completed" && body.status !== "aborted") ||
      !isNonEmpty(body.endedAt) ||
      !Array.isArray(body.turns)
    ) {
      return fail("invalid_request", "status, endedAt, turns は必須です。");
    }
    if (session.status !== "active") return fail("conflict", "すでに終了したセッションです。");
    session.status = body.status;
    session.endedAt = body.endedAt;
    state.transcripts.set(session.id as string, body.turns as Json[]);
    return HttpResponse.json(session);
  }),

  http.post("*/api/sessions/:id/evaluation", async ({ params, request }) => {
    const session = state.sessions.find((s) => s.id === params.id);
    if (!session) return fail("not_found");
    if (state.evaluations.has(session.id as string))
      return fail("conflict", "評価は生成済みです。");
    // 保存済みの文字起こしが無ければ、本文の turns を使う(保存はしない)
    const saved = state.transcripts.get(session.id as string) ?? [];
    const body = await readJson(request);
    const inline = body && Array.isArray(body.turns) ? body.turns : [];
    if (saved.length === 0 && inline.length === 0) {
      return fail("unprocessable", "文字起こしが無いため評価を生成できません。");
    }
    const skill = state.skills.find((k) => k.id === session.skillId);
    const criteria = skill ? parseSkillDefinition(skill.body as string).criteria : [];
    const evaluation = {
      ...EVALUATION,
      id: crypto.randomUUID(),
      sessionId: session.id,
      // スキルの評価基準があれば、それに沿った採点にする(点数はダミー)
      ...(criteria.length > 0
        ? {
            scores: criteria.map((c, i) => ({
              criterion: c.name,
              score: [4.2, 3.4, 4.0, 3.6][i % 4],
              maxScore: 5,
              comment: "(モック)採点コメントです。",
            })),
          }
        : {}),
      createdAt: now(),
    };
    state.evaluations.set(session.id as string, evaluation);
    return HttpResponse.json(evaluation, { status: 201 });
  }),

  // ---- profile ----
  http.get("*/api/profile", () =>
    state.profile ? HttpResponse.json(state.profile) : fail("not_found"),
  ),

  http.put("*/api/profile", async ({ request }) => {
    const body = await readJson(request);
    if (!body) return fail("invalid_request");
    const created = state.profile === null;
    const ts = now();
    state.profile = {
      workHistory: [],
      skills: [],
      education: [],
      target: {},
      selfPr: "",
      ...body,
      id: (state.profile?.id as string | undefined) ?? crypto.randomUUID(),
      createdAt: (state.profile?.createdAt as string | undefined) ?? ts,
      updatedAt: ts,
    };
    return HttpResponse.json(state.profile, { status: created ? 201 : 200 });
  }),

  http.delete("*/api/profile", () => {
    if (!state.profile) return fail("not_found");
    state.profile = null;
    return new HttpResponse(null, { status: 204 });
  }),

  // F-11: 応募書類からの取り込み(保存はしない。固定の下書きを返す)
  http.post("*/api/profile/import", async ({ request }) => {
    const body = await readJson(request);
    if (
      !body ||
      !["application/pdf", "text/plain", "text/markdown"].includes(String(body.mimeType)) ||
      !isNonEmpty(body.data)
    ) {
      return fail("invalid_request", "mimeType, data を正しく指定してください。");
    }
    return HttpResponse.json({
      workHistory: [
        {
          company: "株式会社サンプル",
          role: "バックエンドエンジニア",
          from: "2019-04",
          to: null,
          achievements: ["API の応答時間を 40% 改善"],
        },
      ],
      skills: ["Go", "TypeScript", "PostgreSQL"],
      education: [{ school: "サンプル大学", field: "情報工学", graduatedOn: "2019-03" }],
      target: {},
      selfPr: "書類から読み取った自己 PR のサンプルです。",
    });
  }),

  // ---- recording(F-12) ----
  // アップロード先(PUT)も MSW が受ける。再生 URL は短い無音の WAV(data URL)。
  http.post("*/api/sessions/:id/recording", async ({ params, request }) => {
    const session = state.sessions.find((s) => s.id === params.id);
    if (!session) return fail("not_found");
    if (session.status === "active") return fail("conflict", "セッションが終了していません。");
    const body = await readJson(request);
    const contentType = String(body?.contentType ?? "audio/webm");
    if (!["audio/webm", "audio/mp4", "audio/ogg"].includes(contentType))
      return fail("invalid_request");
    const cur = state.recordings.get(params.id as string);
    if (cur?.uploaded) return fail("conflict", "録音は保存済みです。");
    const rec = { id: crypto.randomUUID(), contentType, uploaded: false, expiresAt: expiresAt() };
    state.recordings.set(params.id as string, rec);
    return HttpResponse.json(
      {
        id: rec.id,
        uploadUrl: `https://mock-r2.invalid/upload/${rec.id}`,
        contentType,
        expiresAt: rec.expiresAt,
      },
      { status: 201 },
    );
  }),

  http.put("https://mock-r2.invalid/upload/:id", () => new HttpResponse(null, { status: 200 })),

  http.post("*/api/sessions/:id/recording/complete", ({ params }) => {
    const rec = state.recordings.get(params.id as string);
    if (!rec) return fail("not_found", "録音が見つかりません。");
    rec.uploaded = true;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("*/api/sessions/:id/recording", ({ params }) => {
    const rec = state.recordings.get(params.id as string);
    if (!rec || !rec.uploaded) return fail("not_found", "録音が見つかりません。");
    return HttpResponse.json({
      url: SILENT_WAV,
      contentType: "audio/wav",
      expiresAt: rec.expiresAt,
    });
  }),

  http.delete("*/api/sessions/:id/recording", ({ params }) => {
    if (!state.recordings.delete(params.id as string))
      return fail("not_found", "録音が見つかりません。");
    return new HttpResponse(null, { status: 204 });
  }),

  // ---- skills ----
  http.get("*/api/skills", ({ request }) => {
    const kind = new URL(request.url).searchParams.get("kind");
    const latest = new Map<string, Json>();
    for (const s of state.skills) {
      const cur = latest.get(s.slug as string);
      if (!cur || (s.version as number) > (cur.version as number)) latest.set(s.slug as string, s);
    }
    const items = [...latest.values()].filter((s) => !kind || s.kind === kind);
    return HttpResponse.json({ items });
  }),

  http.post("*/api/skills", async ({ request }) => {
    const body = await readJson(request);
    if (
      !body ||
      typeof body.slug !== "string" ||
      !SLUG.test(body.slug) ||
      !isNonEmpty(body.name) ||
      !isNonEmpty(body.body)
    ) {
      return fail("invalid_request", "slug, name, body を正しく指定してください。");
    }
    if (state.skills.some((s) => s.slug === body.slug))
      return fail("conflict", "slug が重複しています。");
    const skill = {
      id: crypto.randomUUID(),
      slug: body.slug,
      version: 1,
      kind: "custom",
      name: body.name,
      body: body.body,
      createdAt: now(),
    };
    state.skills.push(skill);
    return HttpResponse.json(skill, { status: 201 });
  }),

  // F-13: 自作スキルのエクスポート/インポート(:id より先に登録する)
  http.get("*/api/skills/export", () => {
    const latest = new Map<string, Json>();
    for (const s of state.skills) {
      const cur = latest.get(s.slug as string);
      if (!cur || (s.version as number) > (cur.version as number)) latest.set(s.slug as string, s);
    }
    const skills = [...latest.values()]
      .filter((s) => s.kind === "custom")
      .map((s) => ({ slug: s.slug, name: s.name, body: s.body }));
    return HttpResponse.json({ format: "interview-skills", version: 1, exportedAt: now(), skills });
  }),

  http.post("*/api/skills/import", async ({ request }) => {
    const body = await readJson(request);
    if (
      !body ||
      body.format !== "interview-skills" ||
      body.version !== 1 ||
      !Array.isArray(body.skills)
    ) {
      return fail("invalid_request", "スキルのファイルの形式が正しくありません。");
    }
    const result = { created: 0, updated: 0, unchanged: 0, skipped: [] as string[] };
    for (const item of body.skills as Json[]) {
      if (
        typeof item.slug !== "string" ||
        !SLUG.test(item.slug) ||
        !isNonEmpty(item.name) ||
        !isNonEmpty(item.body)
      ) {
        return fail("invalid_request", "slug, name, body を正しく指定してください。");
      }
    }
    for (const item of body.skills as Json[]) {
      const same = state.skills.filter((s) => s.slug === item.slug);
      const latest = same.sort((a, b) => (b.version as number) - (a.version as number))[0];
      if (latest?.kind === "standard") {
        result.skipped.push(item.slug as string);
        continue;
      }
      if (latest && latest.name === item.name && latest.body === item.body) {
        result.unchanged++;
        continue;
      }
      state.skills.push({
        id: crypto.randomUUID(),
        slug: item.slug,
        version: latest ? (latest.version as number) + 1 : 1,
        kind: "custom",
        name: item.name,
        body: item.body,
        createdAt: now(),
      });
      if (latest) result.updated++;
      else result.created++;
    }
    return HttpResponse.json(result);
  }),

  http.get("*/api/skills/:id", ({ params }) => {
    const skill = state.skills.find((s) => s.id === params.id);
    return skill ? HttpResponse.json(skill) : fail("not_found");
  }),

  http.put("*/api/skills/:id", async ({ params, request }) => {
    const skill = state.skills.find((s) => s.id === params.id);
    if (!skill) return fail("not_found");
    if (skill.kind === "standard") return fail("forbidden");
    const body = await readJson(request);
    if (!body || !isNonEmpty(body.name) || !isNonEmpty(body.body)) {
      return fail("invalid_request", "name, body は必須です。");
    }
    const maxVersion = Math.max(
      ...state.skills.filter((s) => s.slug === skill.slug).map((s) => s.version as number),
    );
    const next = {
      ...skill,
      id: crypto.randomUUID(),
      version: maxVersion + 1,
      name: body.name,
      body: body.body,
      createdAt: now(),
    };
    state.skills.push(next);
    return HttpResponse.json(next);
  }),

  http.delete("*/api/skills/:id", ({ params }) => {
    const idx = state.skills.findIndex((s) => s.id === params.id);
    if (idx < 0) return fail("not_found");
    const skill = state.skills[idx];
    if (skill.kind === "standard") return fail("forbidden");
    if (state.sessions.some((s) => s.skillId === skill.id)) {
      return fail("conflict", "セッションから参照されているため削除できません。");
    }
    state.skills.splice(idx, 1);
    return new HttpResponse(null, { status: 204 });
  }),

  // ---- usage ----
  http.get("*/api/usage", ({ request }) => {
    const month = new URL(request.url).searchParams.get("month") ?? currentMonth();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail("invalid_request");
    const sessions = state.sessions
      .filter((s) => monthOf(String(s.startedAt)) === month)
      .map((s) => ({
        sessionId: s.id,
        startedAt: s.startedAt,
        status: s.status,
        durationSeconds: s.endedAt
          ? Math.max(
              0,
              Math.round((Date.parse(String(s.endedAt)) - Date.parse(String(s.startedAt))) / 1000),
            )
          : 0,
      }));
    const totalSeconds = sessions.reduce((sum, s) => sum + s.durationSeconds, 0);
    return HttpResponse.json({
      month,
      timezone: "Asia/Tokyo",
      sessionCount: sessions.length,
      totalSeconds,
      sessions,
      limits: {
        maxSessionSeconds: USAGE_MAX_SESSION_SECONDS,
        monthlyLimitSeconds: USAGE_MONTHLY_LIMIT_SECONDS,
        alertRatio: USAGE_ALERT_RATIO,
      },
      status: usageStatus(totalSeconds),
    });
  }),

  // ---- data ----
  http.delete("*/api/data", ({ request }) => {
    if (new URL(request.url).searchParams.get("confirm") !== "delete-all") {
      return fail("invalid_request", "confirm=delete-all が必要です。");
    }
    state.profile = null;
    state.skills = state.skills.filter((s) => s.kind === "standard");
    state.sessions = [];
    state.transcripts.clear();
    state.evaluations.clear();
    state.recordings.clear();
    return new HttpResponse(null, { status: 204 });
  }),
];
