/**
 * ログインなしでアクセスできるパスか(ログイン画面・Auth.js のエンドポイント・health・Live プロキシの内部 API)。
 *
 * `/api/internal/live-setup` は Live プロキシ(サーバー)から Cookie なしで呼ばれる。ログインではなく、
 * Go 側がプロキシ共有トークン(x-live-proxy-token)と接続チケットで認証する。他の `/api/internal/` は含めない。
 */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/api/health" ||
    pathname === "/api/internal/live-setup" ||
    pathname.startsWith("/api/auth/")
  );
}
