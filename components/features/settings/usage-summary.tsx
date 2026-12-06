import { Alert } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { Stack } from "@/components/common/stack";
import { Text } from "@/components/common/text";
import { type UsageView, usageNotice } from "@/lib/usage";

export type UsageSummaryProps = {
  view: UsageView;
};

/** 今月の利用時間と上限(使用率のバー・警告)。超過しても練習は止めず、警告だけ出す。 */
export function UsageSummary({ view }: UsageSummaryProps) {
  const notice = usageNotice(view);
  const over = view.status === "warning" || view.status === "exceeded";
  return (
    <Stack gap="sm">
      <Text size="lg" bold>
        {view.usedMinutes} 分
        {view.limitMinutes !== null ? (
          <Text as="span" size="sm" tone="muted">
            {" "}
            / 上限 {view.limitMinutes} 分
          </Text>
        ) : null}
      </Text>
      {view.percent !== null ? (
        <Progress
          value={view.percent}
          tone={over ? "coral" : "primary"}
          label="今月の利用時間の上限に対する割合"
        />
      ) : null}
      <Text size="sm" tone="muted">
        今月のセッション {view.sessionCount} 件
        {view.sessionMaxMinutes !== null ? `・1 回の最大 ${view.sessionMaxMinutes} 分` : ""}
        {view.limitMinutes === null ? "・上限は未設定です" : ""}
      </Text>
      {notice ? (
        <Alert tone="warning" role="status" title={notice.title}>
          {notice.body}
        </Alert>
      ) : null}
    </Stack>
  );
}
