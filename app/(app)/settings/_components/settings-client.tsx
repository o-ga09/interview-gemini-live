"use client";

import { BulletList } from "@/components/common/bullet-list";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { NumberField } from "@/components/common/number-field";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { Cluster, Stack } from "@/components/common/stack";
import { Text } from "@/components/common/text";
import { SettingToggleRow } from "@/components/features/settings/setting-toggle-row";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useDeleteAllData } from "@/hooks/use-delete-all-data";
import { useSettings } from "@/hooks/use-settings";
import { clampMinutes } from "@/lib/settings";

/** S-8 設定・プライバシー: 保存・送信するデータの説明、練習の設定、全データ削除。 */
export function SettingsClient() {
  const [settings, update] = useSettings();
  const deletion = useDeleteAllData();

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
                <strong>保存するもの:</strong> プロフィール、自作スキル、文字起こし、評価結果。
              </>,
              <>
                <strong>外部へ送信するもの:</strong> 面接中の音声とプロフィールの要約が
                Google(Gemini API)へ送られます。
              </>,
              <>
                <strong>共有:</strong> 他の人へ共有する機能はありません。
              </>,
            ]}
          />
        </SectionCard>

        <SectionCard title="練習の設定">
          <SettingToggleRow
            label="練習音声を録音して保存する"
            description="オフのとき、保存されるのは文字起こしのみです。"
            checked={settings.recordAudio}
            onCheckedChange={(recordAudio) => update({ recordAudio })}
          />
          <NumberField
            compact
            label="1 回の練習の最大時間(分)"
            value={settings.maxMinutes}
            onChange={(v) => update({ maxMinutes: clampMinutes(v) })}
          />
          <NumberField
            compact
            label="今月の利用時間の目安(分)。超えるとお知らせします"
            value={settings.monthlyMinutes}
            onChange={(v) => update({ monthlyMinutes: clampMinutes(v) })}
          />
          <Text size="sm" tone="muted">
            練習の設定は、このブラウザに保存されます。
          </Text>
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
