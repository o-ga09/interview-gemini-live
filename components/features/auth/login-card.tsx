import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Card, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/common/stack";

export type LoginCardProps = {
  /** ログイン失敗時のメッセージ */
  errorMessage?: string | null;
};

/** ログイン画面の本体。Google ログインへのリンクだけを持つ。 */
export function LoginCard({ errorMessage }: LoginCardProps) {
  return (
    <Card className="mx-auto mt-24 w-full max-w-sm">
      <Stack gap="lg">
        <CardTitle>面接練習にログイン</CardTitle>
        {errorMessage ? <Alert tone="danger" title={errorMessage} /> : null}
        {/* Route Handler へのリダイレクトなのでプリフェッチしない */}
        <Link
          prefetch={false}
          href="/auth/google"
          className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-7 text-base font-bold text-primary-text hover:bg-primary-dark"
        >
          Google でログイン
        </Link>
      </Stack>
    </Card>
  );
}
