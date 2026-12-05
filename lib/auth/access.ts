/** ログインなしでアクセスできるパスか(ログイン画面・Auth.js のエンドポイント・health)。 */
export function isPublicPath(pathname: string): boolean {
  return pathname === "/login" || pathname === "/api/health" || pathname.startsWith("/api/auth/");
}
