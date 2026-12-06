import type {
  ApiErrorBody,
  ApiErrorCode,
  CreateEvaluationRequest,
  CreateSessionRequest,
  CreateSessionResponse,
  CreateRecordingResponse,
  CreateSkillRequest,
  ImportProfileRequest,
  Evaluation,
  ImportSkillsResult,
  Profile,
  Recording,
  ProfileInput,
  SaveTranscriptRequest,
  Session,
  SessionDetail,
  SessionList,
  SkillExport,
  Skill,
  UpdateSkillRequest,
  Usage,
} from "./types";

/** API がエラーを返したとき(または応答を解釈できなかったとき)の例外。message は画面に表示できる。 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const NETWORK_MESSAGE =
  "サーバーに接続できませんでした。通信状況を確認して、もう一度お試しください。";
const UNKNOWN_MESSAGE = "サーバーでエラーが発生しました。しばらくしてからもう一度お試しください。";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("internal_error", NETWORK_MESSAGE, 0);
  }

  if (res.status === 204) return undefined as T;

  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as Partial<ApiErrorBody> | null;
    throw new ApiError(err?.code ?? "internal_error", err?.message ?? UNKNOWN_MESSAGE, res.status);
  }
  return (await res.json()) as T;
}

/** 対象が無い(404)ことを正常系として扱う。 */
async function orNull<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (e) {
    if (e instanceof ApiError && e.code === "not_found") return null;
    throw e;
  }
}

/** docs/api/openapi.yaml のエンドポイントを呼ぶクライアント。画面からは hooks 経由で使う。 */
export const api = {
  profile: {
    /** 未入力なら null */
    get: () => orNull(request<Profile>("GET", "/api/profile")),
    save: (input: ProfileInput) => request<Profile>("PUT", "/api/profile", input),
    remove: () => request<void>("DELETE", "/api/profile"),
    /** 書類から読み取った下書き。保存はされない(保存は save) */
    import: (file: ImportProfileRequest) =>
      request<ProfileInput>("POST", "/api/profile/import", file),
  },
  skills: {
    list: async () => (await request<{ items: Skill[] }>("GET", "/api/skills")).items,
    get: (id: string) => request<Skill>("GET", `/api/skills/${id}`),
    create: (input: CreateSkillRequest) => request<Skill>("POST", "/api/skills", input),
    update: (id: string, input: UpdateSkillRequest) =>
      request<Skill>("PUT", `/api/skills/${id}`, input),
    remove: (id: string) => request<void>("DELETE", `/api/skills/${id}`),
    export: () => request<SkillExport>("GET", "/api/skills/export"),
    import: (file: SkillExport) => request<ImportSkillsResult>("POST", "/api/skills/import", file),
  },
  sessions: {
    list: (limit = 100) => request<SessionList>("GET", `/api/sessions?limit=${limit}`),
    get: (id: string) => request<SessionDetail>("GET", `/api/sessions/${id}`),
    create: (input: CreateSessionRequest) =>
      request<CreateSessionResponse>("POST", "/api/sessions", input),
    saveTranscript: (id: string, input: SaveTranscriptRequest) =>
      request<Session>("POST", `/api/sessions/${id}/transcript`, input),
    createEvaluation: (id: string, input?: CreateEvaluationRequest) =>
      request<Evaluation>("POST", `/api/sessions/${id}/evaluation`, input),
    remove: (id: string) => request<void>("DELETE", `/api/sessions/${id}`),
    recording: {
      create: (id: string, contentType: string) =>
        request<CreateRecordingResponse>("POST", `/api/sessions/${id}/recording`, { contentType }),
      complete: (id: string) => request<void>("POST", `/api/sessions/${id}/recording/complete`),
      /** 録音が無い(未保存・削除済み)なら null */
      get: (id: string) => orNull(request<Recording>("GET", `/api/sessions/${id}/recording`)),
      remove: (id: string) => request<void>("DELETE", `/api/sessions/${id}/recording`),
    },
  },
  usage: {
    /** month は YYYY-MM(JST)。省略時は今月 */
    get: (month?: string) =>
      request<Usage>("GET", month ? `/api/usage?month=${month}` : "/api/usage"),
  },
  data: {
    removeAll: () => request<void>("DELETE", "/api/data?confirm=delete-all"),
  },
};
