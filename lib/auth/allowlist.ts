/** ログインを許可するメールアドレスか(大文字小文字は区別しない)。許可リストが空なら誰も許可しない。 */
export function isAllowedEmail(email: string | undefined, allowed: string | undefined): boolean {
  const target = email?.trim().toLowerCase();
  const owner = allowed?.trim().toLowerCase();
  if (!target || !owner) return false;
  return target === owner;
}
