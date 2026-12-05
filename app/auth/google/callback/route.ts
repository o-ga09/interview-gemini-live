import { NextResponse, type NextRequest } from "next/server";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import { getAuthConfig } from "@/lib/auth/config";
import { exchangeCode } from "@/lib/auth/google";
import { OAUTH_COOKIE, parseOAuthFlow } from "@/lib/auth/oauth-cookie";
import { createSession, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from "@/lib/auth/session";

function failure(request: NextRequest, error: "denied" | "forbidden" | "failed") {
  const res = NextResponse.redirect(new URL(`/login?error=${error}`, request.nextUrl.origin));
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/auth/google" });
  return res;
}

/** GET /auth/google/callback: コードを検証し、許可された本人だけセッションを発行する。 */
export async function GET(request: NextRequest) {
  const config = getAuthConfig();
  const params = request.nextUrl.searchParams;
  const flow = parseOAuthFlow(request.cookies.get(OAUTH_COOKIE)?.value);

  if (params.get("error")) return failure(request, "denied");
  const code = params.get("code");
  if (!flow || !code || params.get("state") !== flow.state) return failure(request, "failed");

  let identity;
  try {
    identity = await exchangeCode({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: new URL("/auth/google/callback", request.nextUrl.origin).toString(),
      code,
      codeVerifier: flow.codeVerifier,
      nonce: flow.nonce,
    });
  } catch {
    return failure(request, "failed");
  }

  if (!identity.emailVerified || !isAllowedEmail(identity.email, config.allowedEmail)) {
    return failure(request, "forbidden");
  }

  const res = NextResponse.redirect(new URL("/", request.nextUrl.origin));
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/auth/google" });
  res.cookies.set(
    SESSION_COOKIE,
    await createSession({ email: identity.email }, config.sessionSecret),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
    },
  );
  return res;
}
