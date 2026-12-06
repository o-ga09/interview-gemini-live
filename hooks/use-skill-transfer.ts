"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { describeImport, exportFileName, parseSkillFile } from "@/lib/skill-transfer";
import { queryKeys } from "./query-keys";
import { errorMessage } from "./resource";

/** ブラウザにファイルとして保存させる。 */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // クリック直後に解放すると、ブラウザによってはダウンロードが始まる前に URL が無効になる。
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** スキルのエクスポート/インポート(F-13)。結果は notice(成功)と error(失敗)で返す。 */
export function useSkillTransfer() {
  const client = useQueryClient();
  const exporting = useMutation({
    mutationFn: async () => {
      const file = await api.skills.export();
      download(exportFileName(new Date()), JSON.stringify(file, null, 2));
      return file.skills.length;
    },
  });
  const importing = useMutation({
    mutationFn: async (file: File) => {
      const parsed = parseSkillFile(await file.text());
      if (!parsed.ok) throw new Error(parsed.message);
      return describeImport(await api.skills.import(parsed.file));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.skills.all }),
  });

  const failure = exporting.error ?? importing.error;
  return {
    pending: exporting.isPending || importing.isPending,
    notice:
      importing.data ??
      (exporting.isSuccess ? `${exporting.data} 件のスキルを書き出しました。` : null),
    error: failure ? errorMessage(failure) : null,
    exportSkills: () => {
      importing.reset();
      exporting.mutate();
    },
    importSkills: (file: File) => {
      exporting.reset();
      importing.mutate(file);
    },
  };
}
