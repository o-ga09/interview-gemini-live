"use client";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FormField } from "@/components/common/form-field";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { Pane, Split } from "@/components/common/split";
import { Grid, Stack } from "@/components/common/stack";
import { Text } from "@/components/common/text";
import { TextLink } from "@/components/common/text-link";
import { WorkHistoryFields } from "@/components/features/profile/work-history-fields";
import { ProfileImportCard } from "@/components/features/profile/profile-import-card";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useProfileEditor } from "@/hooks/use-profile-editor";
import type { Profile } from "@/lib/api/types";

export type ProfileEditorProps = {
  profile: Profile | null;
};

/** プロフィールの入力フォーム(志望先・職歴・スキル・学歴・自己 PR)と保存範囲の説明。 */
export function ProfileEditor({ profile }: ProfileEditorProps) {
  const editor = useProfileEditor(profile);
  const { form } = editor;

  return (
    <Stack gap="xl">
      <PageHeader
        title="プロフィール"
        description="面接官はここに書いた内容をもとに質問します。"
        actions={
          <>
            <Button
              variant="danger-outline"
              disabled={!editor.persisted || editor.pending}
              onClick={editor.askDelete}
            >
              プロフィールを削除
            </Button>
            <Button disabled={editor.pending} onClick={editor.save}>
              {editor.pending ? "保存しています…" : "保存する"}
            </Button>
          </>
        }
      />

      {editor.problem ? (
        <Alert tone="danger" title="保存できません。">
          {editor.problem}
        </Alert>
      ) : null}
      {editor.imported ? (
        <Alert tone="info" role="status" title="読み取った内容をフォームに入れました。">
          まだ保存されていません。確認・修正して「保存する」を押してください。
        </Alert>
      ) : null}
      {editor.importProblem ? (
        <Alert tone="danger" title="書類を読み取れませんでした。">
          {editor.importProblem}
        </Alert>
      ) : null}
      {editor.saved ? (
        <Alert tone="info" role="status" title="保存しました。">
          次の練習から、この内容で面接官が質問します。
        </Alert>
      ) : null}

      <Split>
        <Pane size="lg" grow>
          <SectionCard title="志望先">
            <Grid min="sm">
              <FormField label="企業名">
                <Input
                  placeholder="例: 株式会社サンプル"
                  value={form.targetCompany}
                  onChange={(e) => editor.setField({ targetCompany: e.target.value })}
                />
              </FormField>
              <FormField label="応募職種">
                <Input
                  placeholder="例: バックエンドエンジニア"
                  value={form.targetRole}
                  onChange={(e) => editor.setField({ targetRole: e.target.value })}
                />
              </FormField>
            </Grid>
            <FormField label="求人の要約">
              <Textarea
                rows={3}
                placeholder="求人票の要点を貼り付けてください"
                value={form.jobSummary}
                onChange={(e) => editor.setField({ jobSummary: e.target.value })}
              />
            </FormField>
          </SectionCard>

          <SectionCard
            title="職歴"
            actions={
              <Button variant="secondary" onClick={editor.addWork}>
                + 職歴を追加
              </Button>
            }
          >
            {form.workHistory.map((w, i) => (
              <WorkHistoryFields
                key={w.key}
                index={i}
                value={w}
                onChange={(patch) => editor.updateWork(w.key, patch)}
                onRemove={() => editor.removeWork(w.key)}
              />
            ))}
          </SectionCard>

          <SectionCard title="スキル・学歴・自己 PR">
            <FormField label="スキル(カンマ区切り)">
              <Input
                placeholder="Go, TypeScript, SQL"
                value={form.skills}
                onChange={(e) => editor.setField({ skills: e.target.value })}
              />
            </FormField>
            <FormField label="学歴">
              <Input
                value={form.education}
                onChange={(e) => editor.setField({ education: e.target.value })}
              />
            </FormField>
            <FormField label="自己 PR">
              <Textarea
                rows={4}
                value={form.selfPr}
                onChange={(e) => editor.setField({ selfPr: e.target.value })}
              />
            </FormField>
          </SectionCard>
        </Pane>

        <Pane size="aside">
          <ProfileImportCard pending={editor.importing} onImport={editor.importFile} />
          <SectionCard title="このデータの扱い" tone="primary" compact>
            <Text size="sm">
              入力内容はあなた専用のデータベースに保存され、いつでも削除できます。
            </Text>
            <Text size="sm">
              面接開始時、プロフィールの要約が
              AI(Gemini)へ送信されます。送る項目は練習の開始前に選べます。
            </Text>
            <TextLink href="/settings">設定・プライバシーで詳しく見る</TextLink>
          </SectionCard>
        </Pane>
      </Split>

      <ConfirmDialog
        open={editor.confirmingImport}
        tone="primary"
        title="入力中の内容を置き換えますか?"
        description="書類から読み取った内容で、いまフォームに入力している内容を置き換えます。保存するまでは元に戻せません(ページを読み込み直すと、保存済みの内容に戻ります)。"
        confirmLabel="置き換える"
        onConfirm={editor.confirmImport}
        onCancel={editor.cancelImport}
      />
      <ConfirmDialog
        open={editor.confirmingDelete}
        title="プロフィールを削除しますか?"
        description="入力した経歴と志望先が消えます。元に戻せません。"
        onConfirm={editor.confirmDelete}
        onCancel={editor.cancelDelete}
      />
    </Stack>
  );
}
