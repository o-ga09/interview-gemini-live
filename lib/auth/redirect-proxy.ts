/**
 * Preview デプロイで Google ログインするための Auth.js リダイレクトプロキシの、戻り先の検査。
 *
 * Google に登録するリダイレクト URI は本番ドメインの 1 件だけ。Preview(`AUTH_REDIRECT_PROXY_URL` を本番に向ける)は
 * 本番のコールバックを経由し、本番が state に載った戻り先(Preview の URL)へ認可コードを転送する。
 * state は `AUTH_SECRET`(本番と Preview で同じ値)で暗号化・署名されているため偽造はできないが、
 * 万一 `AUTH_SECRET` を共有する別の場所へ認可コードが渡らないよう、本番側で戻り先を自プロジェクトの
 * `*.vercel.app` に限定する(オープンリダイレクト対策)。
 */

/** 自プロジェクトの Preview ホストを表す設定。どちらかが無ければ、同一オリジン以外への転送は全て拒否する。 */
export type PreviewHostRule = {
  /** Vercel のプロジェクト名(例: interview-gemini-live) */
  project?: string;
  /** Vercel のチーム(アカウント)の slug(例: oga09s-projects) */
  team?: string;
};

const LABEL = /^[a-z0-9-]+$/;

/** Preview の URL(`<project>-<hash>-<team>.vercel.app` / `<project>-git-<branch>-<team>.vercel.app`)か。 */
export function isPreviewHost(hostname: string, rule: PreviewHostRule): boolean {
  const { project, team } = rule;
  if (!project || !team || !LABEL.test(project) || !LABEL.test(team)) return false;
  const prefix = `${project}-`;
  const suffix = `-${team}.vercel.app`;
  if (!hostname.startsWith(prefix) || !hostname.endsWith(suffix)) return false;
  const middle = hostname.slice(prefix.length, hostname.length - suffix.length);
  return middle.length > 0 && LABEL.test(middle);
}

/**
 * コールバックの応答の転送先(Location)を許可してよいか。
 * 同じオリジン(通常のログインの完了)か、自プロジェクトの Preview(https・標準ポート・認証情報なし)だけ許可する。
 */
export function isAllowedReturnLocation(
  location: string,
  requestUrl: string,
  rule: PreviewHostRule,
): boolean {
  let target: URL;
  let request: URL;
  try {
    request = new URL(requestUrl);
    target = new URL(location, request);
  } catch {
    return false;
  }
  if (target.origin === request.origin) return true;
  return (
    target.protocol === "https:" &&
    target.port === "" &&
    target.username === "" &&
    target.password === "" &&
    isPreviewHost(target.hostname, rule)
  );
}

const CALLBACK_PATH = /^\/api\/auth\/callback\/[^/]+$/;

/**
 * Auth.js のコールバック応答が、許可されない戻り先へのリダイレクトなら差し替える(許可されるものはそのまま返す)。
 * 他のパスや、リダイレクトでない応答には触れない。
 */
export function guardProxyRedirect(
  request: Request,
  response: Response,
  rule: PreviewHostRule,
): Response {
  if (!CALLBACK_PATH.test(new URL(request.url).pathname)) return response;
  const location = response.headers.get("location");
  if (response.status < 300 || response.status >= 400 || !location) return response;
  if (isAllowedReturnLocation(location, request.url, rule)) return response;
  return new Response(null, {
    status: 302,
    headers: { location: new URL("/login?error=Configuration", request.url).toString() },
  });
}
