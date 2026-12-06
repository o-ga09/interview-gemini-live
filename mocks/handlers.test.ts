import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { resetMockState } from "./handlers";
import { server } from "./node";
import { SESSION_COMPLETED, SKILL_STANDARD_HR } from "./fixtures";

const BASE = "http://localhost";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockState();
});
afterAll(() => server.close());

function call(method: string, path: string, body?: unknown) {
  return fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("health", () => {
  it("200 ok", async () => {
    const res = await call("GET", "/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});

describe("sessions", () => {
  it("作成すると接続チケットが返り、一覧の先頭に active で載る", async () => {
    const res = await call("POST", "/api/sessions", { skillId: SKILL_STANDARD_HR.id });
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.token).toMatch(/^v1\./);

    const list = await (await call("GET", "/api/sessions")).json();
    expect(list.items[0]).toMatchObject({ id: created.sessionId, status: "active", endedAt: null });
  });

  it.each([
    ["skillId なし", {}, 400],
    ["存在しないスキル", { skillId: "00000000-0000-4000-8000-000000000000" }, 404],
  ])("作成: %s", async (_name, body, status) => {
    expect((await call("POST", "/api/sessions", body)).status).toBe(status);
  });

  it("プロフィール未入力で profileScope 省略は 422、空配列なら作成できる", async () => {
    await call("DELETE", "/api/profile");
    expect((await call("POST", "/api/sessions", { skillId: SKILL_STANDARD_HR.id })).status).toBe(
      422,
    );
    const res = await call("POST", "/api/sessions", {
      skillId: SKILL_STANDARD_HR.id,
      profileScope: [],
    });
    expect(res.status).toBe(201);
  });

  it("ページングは nextCursor で続きを取得できる", async () => {
    await call("POST", "/api/sessions", { skillId: SKILL_STANDARD_HR.id });
    const first = await (await call("GET", "/api/sessions?limit=1")).json();
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBe("1");
    const second = await (
      await call("GET", `/api/sessions?limit=1&cursor=${first.nextCursor}`)
    ).json();
    expect(second.items[0].id).toBe(SESSION_COMPLETED.id);
    expect(second.nextCursor).toBeNull();
  });

  it("limit 範囲外は 400", async () => {
    expect((await call("GET", "/api/sessions?limit=0")).status).toBe(400);
    expect((await call("GET", "/api/sessions?limit=101")).status).toBe(400);
  });

  it("文字起こし保存 → 評価生成 → 詳細取得 → 削除", async () => {
    const { sessionId } = await (
      await call("POST", "/api/sessions", { skillId: SKILL_STANDARD_HR.id })
    ).json();

    // 文字起こし保存前は評価を生成できない
    expect((await call("POST", `/api/sessions/${sessionId}/evaluation`)).status).toBe(422);

    const saved = await call("POST", `/api/sessions/${sessionId}/transcript`, {
      status: "completed",
      endedAt: "2026-12-05T02:00:00Z",
      turns: [
        { seq: 0, speaker: "candidate", text: "こんにちは", spokenAt: "2026-12-05T01:59:00Z" },
      ],
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ status: "completed" });

    // 終了済みへの再保存は 409
    const again = await call("POST", `/api/sessions/${sessionId}/transcript`, {
      status: "completed",
      endedAt: "2026-12-05T02:00:00Z",
      turns: [],
    });
    expect(again.status).toBe(409);

    expect((await call("POST", `/api/sessions/${sessionId}/evaluation`)).status).toBe(201);
    expect((await call("POST", `/api/sessions/${sessionId}/evaluation`)).status).toBe(409);

    const detail = await (await call("GET", `/api/sessions/${sessionId}`)).json();
    expect(detail.transcript).toHaveLength(1);
    expect(detail.evaluation.sessionId).toBe(sessionId);

    expect((await call("DELETE", `/api/sessions/${sessionId}`)).status).toBe(204);
    expect((await call("GET", `/api/sessions/${sessionId}`)).status).toBe(404);
  });

  it("文字起こしを保存しないセッションは、本文の turns で評価でき、turns は保存されない", async () => {
    const { sessionId } = await (
      await call("POST", "/api/sessions", { skillId: SKILL_STANDARD_HR.id })
    ).json();
    await call("POST", `/api/sessions/${sessionId}/transcript`, {
      status: "completed",
      endedAt: "2026-12-05T02:00:00Z",
      turns: [],
    });
    const turns = [
      { seq: 0, speaker: "candidate", text: "こんにちは", spokenAt: "2026-12-05T01:59:00Z" },
    ];
    expect(
      (await call("POST", `/api/sessions/${sessionId}/evaluation`, { turns: [] })).status,
    ).toBe(422);
    expect((await call("POST", `/api/sessions/${sessionId}/evaluation`, { turns })).status).toBe(
      201,
    );
    const detail = await (await call("GET", `/api/sessions/${sessionId}`)).json();
    expect(detail.transcript).toHaveLength(0);
    expect(detail.evaluation.sessionId).toBe(sessionId);
  });

  it("transcript の body が不正なら 400", async () => {
    const res = await call("POST", `/api/sessions/${SESSION_COMPLETED.id}/transcript`, {
      status: "x",
    });
    expect(res.status).toBe(400);
  });
});

describe("profile", () => {
  it("削除後は 404、PUT で 201 作成、再 PUT で 200 更新", async () => {
    expect((await call("DELETE", "/api/profile")).status).toBe(204);
    expect((await call("GET", "/api/profile")).status).toBe(404);
    expect((await call("DELETE", "/api/profile")).status).toBe(404);

    const created = await call("PUT", "/api/profile", { selfPr: "A" });
    expect(created.status).toBe(201);
    const first = await created.json();
    expect(first).toMatchObject({ selfPr: "A", skills: [], workHistory: [] });

    const updated = await call("PUT", "/api/profile", { selfPr: "B" });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ id: first.id, selfPr: "B" });
  });
});

describe("skills", () => {
  it("一覧は kind で絞り込める", async () => {
    const all = await (await call("GET", "/api/skills")).json();
    expect(all.items).toHaveLength(2);
    const custom = await (await call("GET", "/api/skills?kind=custom")).json();
    expect(custom.items).toEqual([]);
  });

  it("作成 → 更新で version が増え、一覧は最新のみ", async () => {
    const created = await call("POST", "/api/skills", {
      slug: "my-skill",
      name: "自作",
      body: "本文",
    });
    expect(created.status).toBe(201);
    const v1 = await created.json();
    expect(v1).toMatchObject({ kind: "custom", version: 1 });

    const updated = await call("PUT", `/api/skills/${v1.id}`, { name: "自作 v2", body: "本文2" });
    expect(updated.status).toBe(200);
    const v2 = await updated.json();
    expect(v2).toMatchObject({ slug: "my-skill", version: 2 });
    expect(v2.id).not.toBe(v1.id);

    const custom = await (await call("GET", "/api/skills?kind=custom")).json();
    expect(custom.items).toHaveLength(1);
    expect(custom.items[0].id).toBe(v2.id);
  });

  it.each([
    ["slug 形式不正", { slug: "Bad Slug", name: "n", body: "b" }, 400],
    ["name なし", { slug: "ok", body: "b" }, 400],
    ["slug 重複", { slug: "hr-general", name: "n", body: "b" }, 409],
  ])("作成: %s", async (_name, body, status) => {
    expect((await call("POST", "/api/skills", body)).status).toBe(status);
  });

  it("標準スキルの更新・削除は 403", async () => {
    expect(
      (await call("PUT", `/api/skills/${SKILL_STANDARD_HR.id}`, { name: "n", body: "b" })).status,
    ).toBe(403);
    expect((await call("DELETE", `/api/skills/${SKILL_STANDARD_HR.id}`)).status).toBe(403);
  });

  it("セッションから参照中の自作スキルの削除は 409", async () => {
    const skill = await (
      await call("POST", "/api/skills", { slug: "used", name: "n", body: "b" })
    ).json();
    await call("POST", "/api/sessions", { skillId: skill.id });
    expect((await call("DELETE", `/api/skills/${skill.id}`)).status).toBe(409);
  });
});

describe("usage", () => {
  it("月ごとにセッションの利用時間を集計する(推奨値の上限つき)", async () => {
    const res = await call("GET", "/api/usage?month=2026-12");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      month: "2026-12",
      timezone: "Asia/Tokyo",
      sessionCount: 1,
      totalSeconds: 900,
      sessions: [{ sessionId: SESSION_COMPLETED.id, status: "completed", durationSeconds: 900 }],
      limits: { maxSessionSeconds: 1800, monthlyLimitSeconds: 18000, alertRatio: 0.8 },
      status: "ok",
    });
  });

  it("別の月は空、形式不正は 400", async () => {
    const empty = await (await call("GET", "/api/usage?month=2000-01")).json();
    expect(empty).toMatchObject({ sessionCount: 0, totalSeconds: 0, sessions: [] });
    expect((await call("GET", "/api/usage?month=2026-13")).status).toBe(400);
  });
});

describe("data", () => {
  it("confirm が無いと 400、あれば自作スキル・履歴・プロフィールを消す(標準スキルは残る)", async () => {
    await call("POST", "/api/skills", { slug: "mine", name: "n", body: "b" });
    expect((await call("DELETE", "/api/data")).status).toBe(400);
    expect((await call("DELETE", "/api/data?confirm=delete-all")).status).toBe(204);

    expect((await call("GET", "/api/profile")).status).toBe(404);
    expect((await (await call("GET", "/api/sessions")).json()).items).toEqual([]);
    expect((await (await call("GET", "/api/skills")).json()).items).toHaveLength(2);
    // セッションとその文字起こし・評価も、詳細・利用量のどちらからも見えなくなる
    expect((await call("GET", `/api/sessions/${SESSION_COMPLETED.id}`)).status).toBe(404);
    expect(await (await call("GET", "/api/usage?month=2026-12")).json()).toMatchObject({
      sessionCount: 0,
    });
  });
});

describe("skills export/import", () => {
  const body = JSON.stringify({ type: "t", tone: "t", topics: ["a"], criteria: [] });

  it("自作スキルだけを書き出し、同じ内容を取り込める(標準は書き出さない・上書きしない)", async () => {
    await call("POST", "/api/skills", { slug: "mine", name: "自作", body });
    const exported = await (await call("GET", "/api/skills/export")).json();
    expect(exported).toMatchObject({ format: "interview-skills", version: 1 });
    expect(exported.skills).toEqual([{ slug: "mine", name: "自作", body }]);

    const standardSlug = (await (await call("GET", "/api/skills?kind=standard")).json()).items[0]
      .slug;
    const res = await call("POST", "/api/skills/import", {
      ...exported,
      skills: [
        ...exported.skills,
        { slug: "other", name: "別", body },
        { slug: standardSlug, name: "乗っ取り", body },
      ],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      created: 1,
      updated: 0,
      unchanged: 1,
      skipped: [standardSlug],
    });
  });

  it("形式が違えば 400", async () => {
    const res = await call("POST", "/api/skills/import", { format: "x", version: 1, skills: [] });
    expect(res.status).toBe(400);
  });
});

describe("profile import", () => {
  it("書類から下書きを返し、保存はしない", async () => {
    const before = await (await call("GET", "/api/profile")).text();
    const res = await call("POST", "/api/profile/import", { mimeType: "text/plain", data: "5pS" });
    expect(res.status).toBe(200);
    const draft = await res.json();
    expect(draft.workHistory[0]).toMatchObject({ company: "株式会社サンプル", to: null });
    expect(await (await call("GET", "/api/profile")).text()).toBe(before);
  });

  it("対応しない形式は 400", async () => {
    const res = await call("POST", "/api/profile/import", { mimeType: "image/png", data: "x" });
    expect(res.status).toBe(400);
  });
});

describe("recording", () => {
  it("開始 → アップロード → 完了で再生でき、削除すると 404", async () => {
    const created = await (
      await call("POST", "/api/sessions", { skillId: SKILL_STANDARD_HR.id, profileScope: [] })
    ).json();
    const id = created.sessionId;
    // 終了前は録音できない
    expect((await call("POST", `/api/sessions/${id}/recording`, {})).status).toBe(409);
    await call("POST", `/api/sessions/${id}/transcript`, {
      status: "completed",
      endedAt: new Date(Date.now() + 60_000).toISOString(),
      turns: [],
    });

    const rec = await call("POST", `/api/sessions/${id}/recording`, { contentType: "audio/webm" });
    expect(rec.status).toBe(201);
    const { uploadUrl } = await rec.json();
    expect((await fetch(uploadUrl, { method: "PUT", body: "x" })).status).toBe(200);
    expect((await call("GET", `/api/sessions/${id}/recording`)).status).toBe(404); // 完了前
    expect((await call("POST", `/api/sessions/${id}/recording/complete`)).status).toBe(204);
    expect(await (await call("GET", `/api/sessions/${id}/recording`)).json()).toMatchObject({
      url: expect.stringContaining("data:audio"),
    });
    expect((await call("POST", `/api/sessions/${id}/recording`, {})).status).toBe(409);
    expect((await call("DELETE", `/api/sessions/${id}/recording`)).status).toBe(204);
    expect((await call("GET", `/api/sessions/${id}/recording`)).status).toBe(404);
  });

  it("形式が違えば 400", async () => {
    const res = await call("POST", `/api/sessions/${SESSION_COMPLETED.id}/recording`, {
      contentType: "audio/wav",
    });
    expect(res.status).toBe(400);
  });
});
