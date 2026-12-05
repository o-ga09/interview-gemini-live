import { describe, expect, it } from "vitest";
import { isPublicPath } from "./access";
import { isAllowedEmail } from "./allowlist";
import { codeChallenge } from "./google";
import { loginErrorMessage } from "./login-error";
import { parseOAuthFlow } from "./oauth-cookie";
import { createSession, verifySession } from "./session";

const SECRET = "x".repeat(32);

describe("isAllowedEmail", () => {
  it.each([
    ["me@example.com", "me@example.com", true],
    ["ME@Example.com", "me@example.com", true],
    ["other@example.com", "me@example.com", false],
    ["", "me@example.com", false],
    [undefined, "me@example.com", false],
    ["me@example.com", "", false],
    ["me@example.com", undefined, false],
  ])("%s / 許可=%s → %s", (email, allowed, want) => {
    expect(isAllowedEmail(email, allowed)).toBe(want);
  });
});

describe("session", () => {
  it("発行したトークンを検証できる", async () => {
    const token = await createSession({ email: "me@example.com" }, SECRET);
    expect(await verifySession(token, SECRET)).toEqual({ email: "me@example.com" });
  });

  it("別の秘密鍵・改ざん・未指定は null", async () => {
    const token = await createSession({ email: "me@example.com" }, SECRET);
    expect(await verifySession(token, "y".repeat(32))).toBeNull();
    expect(await verifySession(`${token}x`, SECRET)).toBeNull();
    expect(await verifySession(undefined, SECRET)).toBeNull();
    expect(await verifySession(token, undefined)).toBeNull();
  });

  it("期限切れは null", async () => {
    const old = new Date("2020-01-01T00:00:00Z");
    const token = await createSession({ email: "me@example.com" }, SECRET, old);
    expect(await verifySession(token, SECRET)).toBeNull();
  });
});

describe("codeChallenge", () => {
  it("RFC 7636 の例と一致する", async () => {
    expect(await codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});

describe("parseOAuthFlow", () => {
  it("正しい値を取り出し、壊れた値は null", () => {
    const flow = { state: "s", nonce: "n", codeVerifier: "v" };
    expect(parseOAuthFlow(JSON.stringify(flow))).toEqual(flow);
    expect(parseOAuthFlow("{")).toBeNull();
    expect(parseOAuthFlow(JSON.stringify({ state: "s" }))).toBeNull();
    expect(parseOAuthFlow(undefined)).toBeNull();
  });
});

describe("isPublicPath", () => {
  it("ログイン関連と health だけ公開", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/google/callback")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/api/sessions")).toBe(false);
  });
});

describe("loginErrorMessage", () => {
  it("コードごとの文言を返す", () => {
    expect(loginErrorMessage(undefined)).toBeNull();
    expect(loginErrorMessage("forbidden")).toContain("許可");
    expect(loginErrorMessage("unknown")).toContain("失敗");
  });
});
