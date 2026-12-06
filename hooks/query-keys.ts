/**
 * TanStack Query のキー(キャッシュの住所)。取得側と、書き込み後の無効化側で同じものを使う。
 * 前方一致で無効化できるよう、親 → 子の順に並べる(例: sessions.all で履歴まわりを一括無効化)。
 */
export const queryKeys = {
  profile: ["profile"] as const,
  skills: {
    all: ["skills"] as const,
    list: () => ["skills", "list"] as const,
    detail: (id: string) => ["skills", "detail", id] as const,
  },
  sessions: {
    all: ["sessions"] as const,
    list: () => ["sessions", "list"] as const,
    detail: (id: string) => ["sessions", "detail", id] as const,
  },
  recording: {
    all: ["recording"] as const,
    detail: (sessionId: string) => ["recording", sessionId] as const,
  },
  usage: {
    all: ["usage"] as const,
    current: () => ["usage", "current"] as const,
  },
};
