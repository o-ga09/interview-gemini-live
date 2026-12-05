import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAllowedEmail } from "@/lib/auth/allowlist";

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

// 環境変数: AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET / AUTH_SECRET(Auth.js が自動で読む)と ALLOWED_EMAIL
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    // 本人(ALLOWED_EMAIL)以外は false を返してログインを拒否する(/login?error=AccessDenied)
    signIn({ profile }) {
      return (
        profile?.email_verified === true &&
        isAllowedEmail(profile.email ?? undefined, process.env.ALLOWED_EMAIL)
      );
    },
  },
});
