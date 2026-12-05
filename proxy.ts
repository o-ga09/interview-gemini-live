import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/auth/access";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/session";

/** ログイン済み(署名と期限が有効)でなければ、ページは /login へ、API は 401 を返す。 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const session = await verifySession(
    request.cookies.get(SESSION_COOKIE)?.value,
    process.env.SESSION_SECRET,
  );
  if (session) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // 静的ファイルは対象外
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
