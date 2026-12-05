"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api/client";
import type { Skill } from "@/lib/api/types";
import { WEIGHT_TOTAL, totalWeight } from "@/lib/skill";
import {
  type SkillForm,
  definitionFromForm,
  formFromSkill,
  newCustomSlug,
  serializeSkillDefinition,
  validateSkillForm,
} from "@/lib/skill-definition";
import { queryKeys } from "./query-keys";
import { errorMessage } from "./resource";

export type SkillEditorMode = "create" | "duplicate" | "update";

/** スキル編集画面の入力状態と保存。duplicate / create は新規作成、update は自作スキルの更新。 */
export function useSkillEditor(skill: Skill | null, mode: SkillEditorMode, onSaved: () => void) {
  const [form, setForm] = useState<SkillForm>(() => formFromSkill(skill, mode === "duplicate"));
  const [attempted, setAttempted] = useState(false);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: { name: string; body: string }) =>
      mode === "update" && skill
        ? api.skills.update(skill.id, input)
        : api.skills.create({ slug: newCustomSlug(crypto.randomUUID()), ...input }),
    // スキル名は履歴の表示にも使うので、スキルと履歴の両方を取り直す
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.skills.all }),
        client.invalidateQueries({ queryKey: queryKeys.sessions.list() }),
      ]),
  });

  const problem = validateSkillForm(form);
  const weightTotal = totalWeight(form.criteria);

  return {
    form,
    weightTotal,
    /** 保存を試みた後、または重みの合計が不正なときに出す入力エラー */
    problem: attempted || weightTotal !== WEIGHT_TOTAL ? problem : null,
    apiError: mutation.error ? errorMessage(mutation.error) : null,
    pending: mutation.isPending,

    patch(patch: Partial<SkillForm>) {
      setForm((f) => ({ ...f, ...patch }));
    },
    setPhase(key: keyof SkillForm["phases"], minutes: number) {
      setForm((f) => ({ ...f, phases: { ...f.phases, [key]: minutes } }));
    },
    setWeight(id: string, weight: number) {
      setForm((f) => ({
        ...f,
        criteria: f.criteria.map((c) => (c.id === id ? { ...c, weight } : c)),
      }));
    },

    async save() {
      setAttempted(true);
      if (validateSkillForm(form) !== null) return;
      const body = serializeSkillDefinition(definitionFromForm(form));
      const name = form.name.trim();
      try {
        await mutation.mutateAsync({ name, body });
        onSaved();
      } catch {
        // エラーは mutation.error として apiError に出る
      }
    },
  };
}
