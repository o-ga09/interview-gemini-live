---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# デザインは TaviNikkiy Design System をベースに、カラースキーマのみ変更する

## Context and Problem Statement

UI の見た目をどう統一するか。オーナーから TaviNikkiy Design System をベースに、**カラースキーマのみ**変更する指定がある。

## Decision Drivers

* オーナー指定(カラーのみ変更)
* 角丸・タイポ・余白・モーション・ガラス/光沢・押下スケールの一貫性
* 面接練習にふさわしい落ち着いた信頼感のある配色
* 文字コントラスト 4.5:1

## Considered Options

* TaviNikkiy をベースに配色のみ差し替える(インディゴ主色の提案)
* TaviNikkiy の配色をそのまま使う(ライム主色)
* 一から独自デザインを作る

## Decision Outcome

Chosen option: "配色のみ差し替え", because オーナー指定のため。具体の配色値(インディゴ主色、コーラル/ティール/バイオレット/アンバー)はワーカーの提案であり、2026-12-05 にオーナーが承認した。

詳細: [docs/design/README.md](../design/README.md)、[color-tokens.md](../design/color-tokens.md)

### Consequences

* Good, because 既存のデザイン資産の構造を再利用できる
* Bad, because 流用元のコンポーネント実装は(コードを持ち込まない限り)Tailwind で再実装が必要

### Confirmation

実装時に、トークンを CSS 変数として定義し、主要な文字/背景の組み合わせが 4.5:1 以上であることをチェックする。

## Pros and Cons of the Options

### 配色のみ差し替え

* Good, because オーナー指定、一貫性
* Neutral, because 配色の最終決定待ち

### 配色をそのまま使う

* Bad, because 面接のトーンと合わない/一部組み合わせが 4.5:1 未満

### 独自デザイン

* Bad, because コスト大、オーナー指定に反する
