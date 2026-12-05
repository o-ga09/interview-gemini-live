export const OAUTH_COOKIE = "oauth_flow";
export const OAUTH_COOKIE_MAX_AGE_SECONDS = 60 * 10;

export type OAuthFlow = { state: string; nonce: string; codeVerifier: string };

/** ログイン開始時に保存した state / nonce / code_verifier を取り出す。壊れていれば null。 */
export function parseOAuthFlow(raw: string | undefined): OAuthFlow | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<OAuthFlow>;
    if (
      typeof v.state === "string" &&
      typeof v.nonce === "string" &&
      typeof v.codeVerifier === "string"
    ) {
      return { state: v.state, nonce: v.nonce, codeVerifier: v.codeVerifier };
    }
  } catch {
    // 不正な値は未ログイン開始として扱う
  }
  return null;
}
