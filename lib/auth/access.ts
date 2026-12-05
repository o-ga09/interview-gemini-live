/** ログインなしでアクセスできるパスか。 */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/api/health" ||
    pathname === "/auth/google" ||
    pathname === "/auth/google/callback"
  );
}
