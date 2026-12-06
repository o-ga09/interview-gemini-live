import { describe, expect, it } from "vitest";
import { IMPORT_MAX_BYTES, bytesToBase64, checkImportFile } from "./profile-import";

describe("checkImportFile", () => {
  it.each([
    { name: "職務経歴書.pdf", mime: "application/pdf" },
    { name: "cv.PDF", mime: "application/pdf" },
    { name: "memo.txt", mime: "text/plain" },
    { name: "cv.md", mime: "text/markdown" },
  ])("$name は送れる", ({ name, mime }) => {
    expect(checkImportFile({ name, size: 100 })).toEqual({ ok: true, mimeType: mime });
  });

  it.each([
    { name: "対応しない形式", file: { name: "cv.docx", size: 100 } },
    { name: "拡張子なし", file: { name: "cv", size: 100 } },
    { name: "空のファイル", file: { name: "cv.pdf", size: 0 } },
    { name: "大きすぎる", file: { name: "cv.pdf", size: IMPORT_MAX_BYTES + 1 } },
  ])("$name は送れない", ({ file }) => {
    expect(checkImportFile(file).ok).toBe(false);
  });

  it("上限ちょうどは送れる", () => {
    expect(checkImportFile({ name: "cv.pdf", size: IMPORT_MAX_BYTES }).ok).toBe(true);
  });
});

describe("bytesToBase64", () => {
  it("base64 にする(Go の標準 base64 と同じ)", () => {
    expect(bytesToBase64(new TextEncoder().encode("Hello"))).toBe("SGVsbG8=");
  });
  it("大きい配列でも変換できる", () => {
    const big = new Uint8Array(1_000_000).fill(65);
    expect(bytesToBase64(big)).toHaveLength(Math.ceil(1_000_000 / 3) * 4);
  });
});
