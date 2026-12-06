import type { ImportSkillsResult, SkillExport } from "./api/types";

/** スキルのファイルのバージョン(docs/api/openapi.yaml の SkillExport)。 */
const FORMAT = "interview-skills";
const VERSION = 1;

/** エクスポートするファイル名(例: interview-skills-2026-12-06.json)。日付は JST。 */
export function exportFileName(now: Date): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return `interview-skills-${jst.toISOString().slice(0, 10)}.json`;
}

export type ParsedSkillFile = { ok: true; file: SkillExport } | { ok: false; message: string };

const INVALID =
  "スキルのファイルとして読み込めませんでした。このアプリでエクスポートしたファイルを選んでください。";

/** 選んだファイルの中身を、取り込める形か軽く確かめる(細かい検証はサーバーが行う)。 */
export function parseSkillFile(text: string): ParsedSkillFile {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, message: INVALID };
  }
  if (typeof v !== "object" || v === null) return { ok: false, message: INVALID };
  const o = v as Record<string, unknown>;
  if (o.format !== FORMAT || o.version !== VERSION || !Array.isArray(o.skills)) {
    return { ok: false, message: INVALID };
  }
  return { ok: true, file: o as unknown as SkillExport };
}

/** 取り込み結果を、画面に出す 1 文にする。 */
export function describeImport(r: ImportSkillsResult): string {
  const parts = [
    r.created > 0 ? `${r.created} 件を新規作成` : null,
    r.updated > 0 ? `${r.updated} 件を更新(新しいバージョン)` : null,
    r.unchanged > 0 ? `${r.unchanged} 件は変更なし` : null,
    r.skipped.length > 0 ? `${r.skipped.length} 件は標準スキルと同じ ID のため取り込まず` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? `${parts.join("、")}。` : "取り込むスキルがありませんでした。";
}
