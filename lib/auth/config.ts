export type AuthConfig = {
  clientId: string;
  clientSecret: string;
  sessionSecret: string;
  allowedEmail: string;
};

/** 認証に必要な環境変数を読む。未設定なら起動時に気づけるよう例外にする。 */
export function getAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const config = {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    sessionSecret: env.SESSION_SECRET,
    allowedEmail: env.ALLOWED_EMAIL,
  };
  const missing = Object.entries(config)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length > 0) {
    throw new Error(`認証用の環境変数が未設定です: ${missing.join(", ")}`);
  }
  if (config.sessionSecret!.length < 32) {
    throw new Error("SESSION_SECRET は 32 文字以上にしてください");
  }
  return config as AuthConfig;
}
