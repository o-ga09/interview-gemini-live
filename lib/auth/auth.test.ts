import { describe, expect, it } from "vitest";
import { isPublicPath } from "./access";
import { isAllowedEmail } from "./allowlist";
import { loginErrorMessage } from "./login-error";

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

describe("isPublicPath", () => {
  it("ログイン関連と health と Live プロキシの内部 API だけ公開", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/auth/callback/google")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/api/internal/live-setup")).toBe(true);
    expect(isPublicPath("/api/internal/cleanup")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/api/sessions")).toBe(false);
  });

  it("Live プロキシ本体(/api/live)と他の内部パスはログインが必要", () => {
    expect(isPublicPath("/api/live")).toBe(false);
    expect(isPublicPath("/api/internal/other")).toBe(false);
    expect(isPublicPath("/api/internal/cleanup/extra")).toBe(false);
    expect(isPublicPath("/api/internal/live-setup/extra")).toBe(false);
  });
});

describe("loginErrorMessage", () => {
  it("Auth.js のエラーコードを文言に変換する", () => {
    expect(loginErrorMessage(undefined)).toBeNull();
    expect(loginErrorMessage("AccessDenied")).toContain("許可");
    expect(loginErrorMessage("Configuration")).toContain("失敗");
  });
});
