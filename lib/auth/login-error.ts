const MESSAGES = {
  denied: "Google でのログインがキャンセルされました。",
  forbidden: "このアカウントは利用を許可されていません。",
  failed: "ログインに失敗しました。もう一度お試しください。",
} as const;

/** `/login?error=` の値を表示文言に変換する。未知の値は汎用の失敗文言にする。 */
export function loginErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return code in MESSAGES ? MESSAGES[code as keyof typeof MESSAGES] : MESSAGES.failed;
}
