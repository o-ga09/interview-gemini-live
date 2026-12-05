import type { UserDisplay } from "@/lib/auth/user-display";

export type UserBadgeProps = {
  user: UserDisplay;
};

/** ログイン中のユーザー(アバター・名前・メールアドレス)。 */
export function UserBadge({ user }: UserBadgeProps) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 px-2" data-testid="user-badge">
      <div
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-bg text-sm font-bold text-primary-ink"
      >
        {user.initial}
      </div>
      <div className="min-w-0 text-sm leading-tight">
        <p className="truncate font-bold">{user.name}</p>
        {user.email ? (
          <p className="truncate text-xs text-main-body-lighter">{user.email}</p>
        ) : null}
      </div>
    </div>
  );
}
