"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api/client";
import { bytesToBase64, checkImportFile } from "@/lib/profile-import";
import type { Profile } from "@/lib/api/types";
import {
  type ProfileForm,
  type WorkHistoryForm,
  blankWorkHistory,
  formFromProfile,
  inputFromForm,
  isFormBlank,
  removeWorkHistory,
  updateWorkHistory,
} from "@/lib/profile";
import { queryKeys } from "./query-keys";
import { errorMessage } from "./resource";

/** プロフィール画面の入力状態と、保存・削除。成功するとプロフィールのキャッシュを更新する(再取得は待たない)。 */
export function useProfileEditor(profile: Profile | null) {
  const client = useQueryClient();
  const [form, setForm] = useState<ProfileForm>(() => formFromProfile(profile));
  // 保存時に学歴の元データを保つための基準。書類を取り込んだら、その内容に差し替える。
  const [base, setBase] = useState<Profile | null>(profile);
  const [imported, setImported] = useState(false);
  const [importProblem, setImportProblem] = useState<string | null>(null);
  // 入力済みのフォームを置き換える前に、利用者の確認を待っている取り込み結果
  const [pendingImport, setPendingImport] = useState<Profile | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const saveMutation = useMutation({
    mutationFn: (input: Parameters<typeof api.profile.save>[0]) => api.profile.save(input),
    onSuccess: (res) => client.setQueryData(queryKeys.profile, res),
  });
  const removeMutation = useMutation({
    mutationFn: () => api.profile.remove(),
    onSuccess: () => client.setQueryData(queryKeys.profile, null),
  });
  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      const check = checkImportFile(file);
      if (!check.ok) throw new Error(check.message);
      const data = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
      return api.profile.import({ mimeType: check.mimeType, data });
    },
  });
  const failure = saveMutation.error ?? removeMutation.error;

  const applyImport = (next: Profile) => {
    setBase(next);
    setForm(formFromProfile(next));
    setSaved(false);
    setInvalid(null);
    setImported(true);
  };

  const touch = () => {
    setSaved(false);
    setInvalid(null);
  };

  return {
    form,
    /** 保存済みのプロフィールがあるか(削除できるか) */
    persisted: profile !== null,
    saved,
    pending: saveMutation.isPending || removeMutation.isPending,
    /** 入力の誤り、または API のエラー */
    problem: invalid ?? (failure ? errorMessage(failure) : null),
    /** 書類の取り込みの状態(フォームを置き換えたあと、保存するまでは反映されない) */
    importing: importMutation.isPending,
    imported,
    importProblem:
      importProblem ?? (importMutation.error ? errorMessage(importMutation.error) : null),
    confirmingDelete,

    setField(patch: Partial<Omit<ProfileForm, "workHistory">>) {
      touch();
      setForm((f) => ({ ...f, ...patch }));
    },
    updateWork(key: number, patch: Partial<Omit<WorkHistoryForm, "key">>) {
      touch();
      setForm((f) => ({ ...f, workHistory: updateWorkHistory(f.workHistory, key, patch) }));
    },
    addWork() {
      setForm((f) => ({ ...f, workHistory: [...f.workHistory, blankWorkHistory()] }));
    },
    removeWork(key: number) {
      touch();
      setForm((f) => ({ ...f, workHistory: removeWorkHistory(f.workHistory, key) }));
    },

    async save() {
      const result = inputFromForm(form, base);
      if (!result.ok) {
        setInvalid(result.message);
        setSaved(false);
        return;
      }
      setInvalid(null);
      removeMutation.reset();
      try {
        await saveMutation.mutateAsync(result.input);
        setSaved(true);
      } catch {
        // エラーは saveMutation.error として problem に出る
      }
    },

    async importFile(file: File) {
      setImportProblem(null);
      setImported(false);
      try {
        const draft = await importMutation.mutateAsync(file);
        const next: Profile = { id: profile?.id ?? "", createdAt: "", updatedAt: "", ...draft };
        // 入力済みの内容を失わないよう、置き換える前に確認する(空のフォームならそのまま入れる)
        if (isFormBlank(form)) applyImport(next);
        else setPendingImport(next);
      } catch {
        // エラーは importMutation.error として importProblem に出る
      }
    },
    /** 取り込み結果でフォームを置き換えるかの確認待ちか */
    confirmingImport: pendingImport !== null,
    confirmImport() {
      if (pendingImport) applyImport(pendingImport);
      setPendingImport(null);
    },
    cancelImport: () => setPendingImport(null),

    askDelete: () => setConfirmingDelete(true),
    cancelDelete: () => setConfirmingDelete(false),
    async confirmDelete() {
      setConfirmingDelete(false);
      saveMutation.reset();
      try {
        await removeMutation.mutateAsync();
        setForm(formFromProfile(null));
        setSaved(false);
      } catch {
        // エラーは removeMutation.error として problem に出る
      }
    },
  };
}
