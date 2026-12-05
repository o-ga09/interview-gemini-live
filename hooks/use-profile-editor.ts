"use client";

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
import { useAction } from "./use-action";

/** プロフィール画面の入力状態と、保存・削除。 */
export function useProfileEditor(profile: Profile | null, onChange: (p: Profile | null) => void) {
  const [form, setForm] = useState<ProfileForm>(() => formFromProfile(profile));
  const [invalid, setInvalid] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const action = useAction();

  const touch = () => {
    setSaved(false);
    setInvalid(null);
  };

  return {
    form,
    /** 保存済みのプロフィールがあるか(削除できるか) */
    persisted: profile !== null,
    saved,
    pending: action.pending,
    /** 入力の誤り、または API のエラー */
    problem: invalid ?? action.error,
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
      const res = await action.run(() => api.profile.save(result.input));
      if (res) {
        setSaved(true);
        onChange(res.value);
      }
    },

    askDelete: () => setConfirmingDelete(true),
    cancelDelete: () => setConfirmingDelete(false),
    async confirmDelete() {
      setConfirmingDelete(false);
      const res = await action.run(() => api.profile.remove());
      if (res) {
        setForm(formFromProfile(null));
        setSaved(false);
        onChange(null);
      }
    },
  };
}
