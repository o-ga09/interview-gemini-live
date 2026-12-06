import { describe, expect, it } from "vitest";
import { guardProxyRedirect, isAllowedReturnLocation, isPreviewHost } from "./redirect-proxy";

const rule = { project: "interview-gemini-live", team: "oga09s-projects" };
const PROD = "https://interview.example.com";
const CALLBACK = `${PROD}/api/auth/callback/google?code=c&state=s`;

describe("isPreviewHost", () => {
  it.each([
    {
      name: "ブランチ固定の URL",
      host: "interview-gemini-live-git-feat-x-oga09s-projects.vercel.app",
      want: true,
    },
    {
      name: "デプロイ固有の URL",
      host: "interview-gemini-live-ab12cd34-oga09s-projects.vercel.app",
      want: true,
    },
    { name: "別プロジェクト", host: "other-app-git-x-oga09s-projects.vercel.app", want: false },
    { name: "別チーム", host: "interview-gemini-live-git-x-evil-projects.vercel.app", want: false },
    {
      name: "vercel.app でないドメイン",
      host: "interview-gemini-live-git-x-oga09s-projects.vercel.app.evil.com",
      want: false,
    },
    { name: "中間が空", host: "interview-gemini-live--oga09s-projects.vercel.app", want: false },
    {
      name: "サブドメイン",
      host: "a.interview-gemini-live-x-oga09s-projects.vercel.app",
      want: false,
    },
  ])("$name", ({ host, want }) => {
    expect(isPreviewHost(host, rule)).toBe(want);
  });

  it("設定が無ければ何も許可しない", () => {
    const host = "interview-gemini-live-git-x-oga09s-projects.vercel.app";
    expect(isPreviewHost(host, {})).toBe(false);
    expect(isPreviewHost(host, { project: "interview-gemini-live" })).toBe(false);
  });
});

describe("isAllowedReturnLocation", () => {
  const preview = "interview-gemini-live-git-feat-x-oga09s-projects.vercel.app";
  it.each([
    { name: "同一オリジン(通常のログイン完了)", loc: `${PROD}/`, want: true },
    { name: "相対パス", loc: "/", want: true },
    {
      name: "自プロジェクトの Preview",
      loc: `https://${preview}/api/auth/callback/google?code=c&state=s`,
      want: true,
    },
    { name: "http は不可", loc: `http://${preview}/`, want: false },
    { name: "ポート付きは不可", loc: `https://${preview}:8443/`, want: false },
    { name: "認証情報付きは不可", loc: `https://user:pw@${preview}/`, want: false },
    { name: "別ドメイン", loc: "https://evil.example.com/api/auth/callback/google", want: false },
    { name: "userinfo でホストを偽装", loc: `https://${preview}@evil.example.com/`, want: false },
    { name: "不正な URL", loc: "http://", want: false },
  ])("$name", ({ loc, want }) => {
    expect(isAllowedReturnLocation(loc, CALLBACK, rule)).toBe(want);
  });
});

describe("guardProxyRedirect", () => {
  const redirect = (loc: string) => new Response(null, { status: 302, headers: { location: loc } });
  const req = (url: string) => new Request(url);

  it("許可された戻り先はそのまま返す", () => {
    const res = redirect(
      "https://interview-gemini-live-git-x-oga09s-projects.vercel.app/api/auth/callback/google?code=c",
    );
    expect(guardProxyRedirect(req(CALLBACK), res, rule)).toBe(res);
  });

  it("許可されない戻り先は /login?error=Configuration に差し替える(認可コードを渡さない)", () => {
    const out = guardProxyRedirect(
      req(CALLBACK),
      redirect("https://evil.example.com/cb?code=c"),
      rule,
    );
    expect(out.status).toBe(302);
    expect(out.headers.get("location")).toBe(`${PROD}/login?error=Configuration`);
  });

  it("設定が無い本番では、他オリジンへの転送を全て拒否する", () => {
    const loc = "https://interview-gemini-live-git-x-oga09s-projects.vercel.app/";
    expect(guardProxyRedirect(req(CALLBACK), redirect(loc), {}).headers.get("location")).toContain(
      "/login",
    );
  });

  it("コールバック以外のパスとリダイレクトでない応答には触れない", () => {
    const res = redirect("https://evil.example.com/");
    expect(guardProxyRedirect(req(`${PROD}/api/auth/signin/google`), res, rule)).toBe(res);
    const ok = new Response("ok", { status: 200 });
    expect(guardProxyRedirect(req(CALLBACK), ok, rule)).toBe(ok);
  });
});
