export type SessionUser = {
  name?: string | null;
  email?: string | null;
};

export type UserDisplay = {
  /** 表示名。名前が無ければメールアドレスのローカル部、どちらも無ければ「ユーザー」 */
  name: string;
  email: string | null;
  /** アバターに出す 1 文字 */
  initial: string;
};

const FALLBACK_NAME = "ユーザー";

/** セッションのユーザー情報を、サイドバーに表示する形へ変換する。 */
export function toUserDisplay(user: SessionUser | undefined | null): UserDisplay {
  const email = user?.email?.trim() || null;
  const name = user?.name?.trim() || email?.split("@")[0] || FALLBACK_NAME;
  return { name, email, initial: [...name][0]?.toUpperCase() ?? FALLBACK_NAME[0] };
}
