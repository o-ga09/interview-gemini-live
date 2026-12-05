import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isPublicPath } from "@/lib/auth/access";

/** 未ログインなら、ページは /login へ、API は 401 を返す。 */
export const proxy = auth((request) => {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname) || request.auth) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
});

export const config = {
  // 静的ファイルは対象外
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
