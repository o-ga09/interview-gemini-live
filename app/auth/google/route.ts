import { NextResponse, type NextRequest } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { buildAuthUrl, randomToken } from "@/lib/auth/google";
import { OAUTH_COOKIE, OAUTH_COOKIE_MAX_AGE_SECONDS } from "@/lib/auth/oauth-cookie";

/** GET /auth/google: Google のログイン画面へリダイレクトする(state / nonce / PKCE)。 */
export async function GET(request: NextRequest) {
  const config = getAuthConfig();
  const state = randomToken();
  const nonce = randomToken();
  const codeVerifier = randomToken();

  const url = await buildAuthUrl({
    clientId: config.clientId,
    redirectUri: new URL("/auth/google/callback", request.nextUrl.origin).toString(),
    state,
    nonce,
    codeVerifier,
  });

  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ state, nonce, codeVerifier }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/auth/google",
    maxAge: OAUTH_COOKIE_MAX_AGE_SECONDS,
  });
  return res;
}
