"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api/client";
import type { Profile } from "@/lib/api/types";
import {
  type ProfileForm,
  type WorkHistoryForm,
  blankWorkHistory,
  formFromProfile,
  inputFromForm,
  removeWorkHistory,
  updateWorkHistory,
} from "@/lib/profile";
import { queryKeys } from "./query-keys";
import { errorMessage } from "./resource";

/** プロフィール画面の入力状態と、保存・削除。成功するとプロフィールのキャッシュを更新する(再取得は待たない)。 */
export function useProfileEditor(profile: Profile | null) {
  const client = useQueryClient();
  const [form, setForm] = useState<ProfileForm>(() => formFromProfile(profile));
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
  const failure = saveMutation.error ?? removeMutation.error;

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
      const result = inputFromForm(form, profile);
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
