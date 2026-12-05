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
  it("ログイン関連と health だけ公開", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/auth/callback/google")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/api/sessions")).toBe(false);
  });
});

describe("loginErrorMessage", () => {
  it("Auth.js のエラーコードを文言に変換する", () => {
    expect(loginErrorMessage(undefined)).toBeNull();
    expect(loginErrorMessage("AccessDenied")).toContain("許可");
    expect(loginErrorMessage("Configuration")).toContain("失敗");
  });
});
