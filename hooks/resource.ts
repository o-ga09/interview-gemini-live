import type { UseQueryResult } from "@tanstack/react-query";

/** 画面が読み取り結果として扱う形(読み込み中・エラー・データ)。取得は TanStack Query が担う。 */
export type Resource<T> = {
  /** 読み込み前は undefined */
  data: T | undefined;
  error: Error | null;
  /** 再取得する(画面は読み込み済みの内容を残したまま更新する) */
  reload: () => void;
};

export function toResource<T>(query: UseQueryResult<T>): Resource<T> {
  return {
    data: query.data,
    // 再取得に失敗しても、読み込み済みの内容があればそれを出し続ける
    error: query.data === undefined ? query.error : null,
    reload: () => void query.refetch(),
  };
}

/** 複数の取得を 1 つにまとめる(どれかが未取得なら data は undefined、最初のエラーを返す)。 */
export function combineResources<A, B, T>(
  a: Resource<A>,
  b: Resource<B>,
  combine: (a: A, b: B) => T,
): Resource<T> {
  return {
    data: a.data !== undefined && b.data !== undefined ? combine(a.data, b.data) : undefined,
    error: a.error ?? b.error,
    reload: () => {
      a.reload();
      b.reload();
    },
  };
}

/** エラーを画面に出す文言にする。 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "処理に失敗しました。";
}
