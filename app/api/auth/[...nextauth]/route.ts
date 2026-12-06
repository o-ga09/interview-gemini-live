import { handlers } from "@/auth";
import { guardProxyRedirect } from "@/lib/auth/redirect-proxy";

/** 戻り先を限定する対象の設定(本番がリダイレクトプロキシとして動くときに使う。docs/deploy.md §3.3)。 */
function previewRule() {
  return { project: process.env.AUTH_PREVIEW_PROJECT, team: process.env.AUTH_PREVIEW_TEAM };
}

export async function GET(request: Request) {
  return guardProxyRedirect(request, await handlers.GET(request as never), previewRule());
}

export const { POST } = handlers;
