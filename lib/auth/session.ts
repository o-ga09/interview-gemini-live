import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export type Session = { email: string };

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/** セッション用の署名付き JWT(HS256)を作る。 */
export async function createSession(
  session: Session,
  secret: string,
  now: Date = new Date(),
): Promise<string> {
  return new SignJWT({ email: session.email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(Math.floor(now.getTime() / 1000))
    .setExpirationTime(Math.floor(now.getTime() / 1000) + SESSION_MAX_AGE_SECONDS)
    .sign(key(secret));
}

/** 署名・有効期限を検証する。不正・期限切れ・未指定なら null。 */
export async function verifySession(
  token: string | undefined,
  secret: string | undefined,
): Promise<Session | null> {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"] });
    return typeof payload.email === "string" ? { email: payload.email } : null;
  } catch {
    return null;
  }
}
