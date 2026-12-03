import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { colorTokens } from "./color-tokens";
import { contrastRatio } from "./contrast";

type Token = keyof typeof colorTokens;
const hex = (name: Token, i: 0 | 1) => colorTokens[name][i];

// [文字, 地, 最小比]。実際に UI で使う組み合わせ
const pairs: Array<[Token, Token, number]> = [
  ["main-body", "main-bg", 4.5],
  ["main-body", "sheet-bg", 4.5],
  ["main-body-lighter", "main-bg", 4.5],
  ["placeholder", "main-bg", 4.5],
  ["main-600", "main-bg", 4.5],
  ["primary-text", "primary", 4.5],
  ["primary-text", "primary-dark", 4.5],
  ["primary-text", "primary-darker", 4.5],
  ["primary-ink", "main-bg", 4.5],
  ["primary-ink", "primary-bg", 4.5],
  ["main-body", "primary-bg", 4.5],
  ["main-900", "main-100", 4.5],
  ["link-text", "main-bg", 4.5],
  ["danger", "main-bg", 4.5],
  ["danger", "danger-bg", 4.5],
  ["success", "success-bg", 4.5],
  ["teal-dark", "teal-bg", 4.5],
  ["coral-dark", "coral-bg", 4.5],
  ["violet-dark", "violet-bg", 4.5],
  ["amber-dark", "amber-bg", 4.5],
  // コントロール境界・フォーカスは 3:1(非テキスト)
  ["main-500", "main-bg", 3],
  ["main-500", "sheet-bg", 3],
];

describe("カラートークンのコントラスト(NF-5)", () => {
  for (const [i, theme] of ["light", "dark"].entries()) {
    for (const [fg, bg, min] of pairs) {
      it(`${theme}: ${fg} on ${bg} >= ${min}:1`, () => {
        expect(contrastRatio(hex(fg, i as 0 | 1), hex(bg, i as 0 | 1))).toBeGreaterThanOrEqual(min);
      });
    }
  }
  it("フォーカスリング色が背景に対して 3:1 以上", () => {
    expect(contrastRatio(hex("primary", 0), hex("main-bg", 0))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(hex("primary-ink", 1), hex("main-bg", 1))).toBeGreaterThanOrEqual(3);
  });
});

describe("tokens.css と color-tokens.ts の同期", () => {
  const css = readFileSync(new URL("../app/tokens.css", import.meta.url), "utf8");
  it("全トークンの light 値が :root に定義されている", () => {
    for (const [name, [light]] of Object.entries(colorTokens)) {
      const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
      expect(norm(css)).toContain(norm(`--c-${name}:${light};`));
    }
  });
});
