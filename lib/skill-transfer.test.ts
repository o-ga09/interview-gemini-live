import { describe, expect, it } from "vitest";
import { describeImport, exportFileName, parseSkillFile } from "./skill-transfer";

describe("exportFileName", () => {
  it("JST の日付になる(UTC の夕方は翌日)", () => {
    expect(exportFileName(new Date("2026-12-06T18:00:00Z"))).toBe(
      "interview-skills-2026-12-07.json",
    );
    expect(exportFileName(new Date("2026-12-06T02:00:00Z"))).toBe(
      "interview-skills-2026-12-06.json",
    );
  });
});

describe("parseSkillFile", () => {
  const valid = { format: "interview-skills", version: 1, skills: [] };

  it("エクスポートしたファイルは読める", () => {
    expect(parseSkillFile(JSON.stringify(valid))).toEqual({ ok: true, file: valid });
  });

  it.each([
    { name: "JSON でない", text: "not json" },
    { name: "null", text: "null" },
    { name: "別の形式", text: JSON.stringify({ ...valid, format: "other" }) },
    { name: "別のバージョン", text: JSON.stringify({ ...valid, version: 2 }) },
    { name: "skills が配列でない", text: JSON.stringify({ ...valid, skills: {} }) },
  ])("$name は読めない", ({ text }) => {
    const r = parseSkillFile(text);
    expect(r.ok).toBe(false);
  });
});

describe("describeImport", () => {
  it("件数ごとに文にする", () => {
    expect(describeImport({ created: 2, updated: 1, unchanged: 0, skipped: ["standard-hr"] })).toBe(
      "2 件を新規作成、1 件を更新(新しいバージョン)、1 件は標準スキルと同じ ID のため取り込まず。",
    );
  });
  it("何も無ければその旨", () => {
    expect(describeImport({ created: 0, updated: 0, unchanged: 0, skipped: [] })).toBe(
      "取り込むスキルがありませんでした。",
    );
  });
});
