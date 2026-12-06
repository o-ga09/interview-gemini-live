/**
 * ログインなしでアクセスできるパスか(ログイン画面・Auth.js のエンドポイント・health・内部 API(Live プロキシ・定期削除))。
 *
 * `/api/internal/live-setup` は Live プロキシ(サーバー)から Cookie なしで呼ばれる。ログインではなく、
 * Go 側がプロキシ共有トークン(x-live-proxy-token)と接続チケットで認証する。
 *
 * `/api/internal/cleanup` は Vercel Cron(Cookie なし)が日次で呼ぶ期限切れデータの削除。Go 側が CRON_SECRET で認証する。
 * 他の `/api/internal/` は含めない。
 */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/api/health" ||
    pathname === "/api/internal/live-setup" ||
    pathname === "/api/internal/cleanup" ||
    pathname.startsWith("/api/auth/")
  );
}
