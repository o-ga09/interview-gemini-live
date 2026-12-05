"use client";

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
import { useAction } from "./use-action";

export type SkillEditorMode = "create" | "duplicate" | "update";

/** スキル編集画面の入力状態と保存。duplicate / create は新規作成、update は自作スキルの更新。 */
export function useSkillEditor(skill: Skill | null, mode: SkillEditorMode, onSaved: () => void) {
  const [form, setForm] = useState<SkillForm>(() => formFromSkill(skill, mode === "duplicate"));
  const [attempted, setAttempted] = useState(false);
  const action = useAction();

  const problem = validateSkillForm(form);
  const weightTotal = totalWeight(form.criteria);

  return {
    form,
    weightTotal,
    /** 保存を試みた後、または重みの合計が不正なときに出す入力エラー */
    problem: attempted || weightTotal !== WEIGHT_TOTAL ? problem : null,
    apiError: action.error,
    pending: action.pending,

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
      const res = await action.run(() =>
        mode === "update" && skill
          ? api.skills.update(skill.id, { name, body })
          : api.skills.create({ slug: newCustomSlug(crypto.randomUUID()), name, body }),
      );
      if (res) onSaved();
    },
  };
}
