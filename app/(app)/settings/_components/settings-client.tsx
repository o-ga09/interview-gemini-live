"use client";

import { BulletList } from "@/components/common/bullet-list";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { PageHeader } from "@/components/common/page-header";
import { ResourceView } from "@/components/common/resource-view";
import { SectionCard } from "@/components/common/section-card";
import { PageSkeleton } from "@/components/common/skeleton";
import { Cluster, Stack } from "@/components/common/stack";
import { Text } from "@/components/common/text";
import { SettingToggleRow } from "@/components/features/settings/setting-toggle-row";
import { UsageSummary } from "@/components/features/settings/usage-summary";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useDeleteAllData } from "@/hooks/use-delete-all-data";
import { useUsage } from "@/hooks/use-usage";
import { useSettings } from "@/hooks/use-settings";

/** S-8 設定・プライバシー: 保存・送信するデータの説明、練習の設定、全データ削除。 */
export function SettingsClient() {
  const [settings, update] = useSettings();
  const deletion = useDeleteAllData();
  const usage = useUsage();

  return (
    <Stack gap="xl">
      <PageHeader
        title="設定・プライバシー"
        description="何がどこに保存され、どこへ送られるかを確認できます。"
      />

      {deletion.done ? (
        <Alert tone="info" role="status" title="すべてのデータを削除しました。" />
      ) : null}
      {deletion.error ? (
        <Alert tone="danger" title="削除できませんでした。">
          {deletion.error}
        </Alert>
      ) : null}

      <Stack gap="lg">
        <SectionCard title="データの保存と送信">
          <BulletList
            items={[
              <>
                <strong>保存するもの:</strong>{" "}
                プロフィール、自作スキル、評価結果、面接の記録(日時・スキル)。
                文字起こしと録音は「練習の設定」でオンにしたときだけ保存します(録音は Cloudflare R2
                の非公開バケットに保存し、あなただけが再生できます)。 保存期間(既定 180
                日)を過ぎた面接の記録は毎日自動で削除されます(個別の削除もできます)。
              </>,
              <>
                <strong>外部へ送信するもの:</strong> 面接中の音声とプロフィールの要約が
                Google(Gemini
                API)へ送られます。「応募書類から取り込む」で選んだファイルも読み取りのために送られますが、保存はしません。
              </>,
              <>
                <strong>共有:</strong> 他の人へ共有する機能はありません。
              </>,
            ]}
          />
        </SectionCard>

        <SectionCard title="練習の設定">
          <SettingToggleRow
            label="文字起こしを保存する"
            description="オフのとき、保存されるのは評価の結果と面接の記録(日時・スキル)のみで、文字起こしは残りません。"
            checked={settings.saveTranscript}
            onCheckedChange={(saveTranscript) => update({ saveTranscript })}
          />
          <SettingToggleRow
            label="練習音声を録音して保存する"
            description="オンのとき、面接中の音声(あなたと面接官)を録音して保存します。履歴の詳細で再生・削除でき、保存期間(既定 180 日)を過ぎると自動で削除されます。オフのときは音声を保存しません。"
            checked={settings.recordAudio}
            onCheckedChange={(recordAudio) => update({ recordAudio })}
          />
          <Text size="sm" tone="muted">
            練習の設定は、このブラウザに保存されます。
          </Text>
        </SectionCard>

        <SectionCard title="今月の利用時間">
          <ResourceView resource={usage} skeleton={<PageSkeleton rows={1} />}>
            {(view) => <UsageSummary view={view} />}
          </ResourceView>
        </SectionCard>

        <SectionCard title="すべてのデータを削除" tone="danger-soft">
          <Cluster gap="md" justify="between">
            <Text size="sm">プロフィール・スキル・履歴をすべて消します。元に戻せません。</Text>
            <Button variant="danger" size="lg" disabled={deletion.pending} onClick={deletion.ask}>
              すべて削除する
            </Button>
          </Cluster>
        </SectionCard>
      </Stack>

      <ConfirmDialog
        open={deletion.open}
        title="すべてのデータを削除しますか?"
        description="プロフィール・スキル・履歴がすべて消えます。元に戻せません。"
        onConfirm={deletion.confirm}
        onCancel={deletion.cancel}
      />
    </Stack>
  );
}
