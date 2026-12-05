import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/common/stack";

export type LoginCardProps = {
  /** ログイン失敗時のメッセージ */
  errorMessage?: string | null;
  /** Google ログインを開始する Server Action */
  action: () => Promise<void>;
};

/** ログイン画面の本体。Google ログインのボタンだけを持つ。 */
export function LoginCard({ errorMessage, action }: LoginCardProps) {
  return (
    <Card className="mx-auto mt-24 w-full max-w-sm">
      <Stack gap="lg">
        <CardTitle>面接練習にログイン</CardTitle>
        {errorMessage ? <Alert tone="danger" title={errorMessage} /> : null}
        <form action={action}>
          <Button type="submit" size="lg" className="w-full">
            Google でログイン
          </Button>
        </form>
      </Stack>
    </Card>
  );
}
