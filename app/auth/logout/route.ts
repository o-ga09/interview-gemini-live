import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/session";

/** POST /auth/logout: セッションを破棄してログイン画面へ戻す。 */
export function POST(request: NextRequest) {
  const res = NextResponse.redirect(new URL("/login", request.nextUrl.origin), 303);
  res.cookies.delete({ name: SESSION_COOKIE, path: "/" });
  return res;
}
