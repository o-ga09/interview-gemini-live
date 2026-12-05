const FORBIDDEN = "このアカウントは利用を許可されていません。";
const FAILED = "ログインに失敗しました。もう一度お試しください。";

/** `/login?error=` の値(Auth.js のエラーコード)を表示文言に変換する。 */
export function loginErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return code === "AccessDenied" ? FORBIDDEN : FAILED;
}
