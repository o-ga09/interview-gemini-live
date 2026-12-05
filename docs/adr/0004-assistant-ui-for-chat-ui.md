---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# チャット UI に assistant-ui を使用する(スタイルは Tailwind)

## Context and Problem Statement

面接中の対話(文字起こし)を表示するチャット UI をどう実装するか。オーナーから assistant-ui と Tailwind の指定がある。

## Decision Drivers

* オーナー指定(assistant-ui、Tailwind)
* メッセージ表示・スクロール・ストリーミング表示を自前実装しない
* デザインシステム([docs/design](../design/README.md))のトークンで見た目を統一する

## Considered Options

* assistant-ui
* 自前のチャット UI コンポーネント
* 他のチャット UI ライブラリ

## Decision Outcome

Chosen option: "assistant-ui", because オーナー指定であり、チャットスレッドの UI プリミティブを提供して見た目を Tailwind で制御できるため。

### 要確認(公式ドキュメントで未検証)

assistant-ui は音声ストリーミング(Live API の WebSocket)を直接扱うライブラリではないと思われるが、**Live API の入出力文字起こしを assistant-ui のメッセージ状態へ接続する方法**(独自ランタイム/外部ストア連携の可否)、音声入出力ボタンの配置、対応する React/Next.js バージョンは、実装前に公式ドキュメントで確認する(本 docs 作成時点では未確認)。

### 実装結果(#11)

* `@assistant-ui/react` の **`useExternalStoreRuntime`** に、画面の文字起こし(面接官 = assistant、あなた = user)を渡して表示する(`components/features/practice/transcript-panel.tsx`)。入力欄は置かない(音声で対話する)。`GeminiLiveVoiceAdapter` は使わず、Live API の接続・再接続・割り込みは自前の `lib/live` で制御する(sessionResumption / GoAway を細かく扱うため)。
* Live API の文字起こしは断片(差分)で届くため、`lib/live/transcript.ts` が話者ごとに 1 つの吹き出しへまとめ、ターンの区切り(`turnComplete` / `interrupted`)で閉じる。assistant-ui には完成した(追記中の)メッセージ列として渡す。
* 見た目は `TranscriptBubble`(デザイントークン)で描き、assistant-ui はメッセージ状態・スクロール(`ThreadPrimitive.Viewport`)を担う。
* 確認済み: モック Live サーバー(`mocks/live-server.ts`)との通しで、断片が逐次表示される。**未確認**: 実 API(日本語)での表示、assistant-ui の将来バージョンでの互換。

### Consequences

* Good, because チャットの基本 UI を短期間で用意できる
* Bad, because 音声セッション状態との接続(アダプタ)が必要になる可能性がある
* Bad, because ライブラリのバージョン追従が必要

### Confirmation

初期実装の中で、Live API の文字起こしを逐次表示でき、デザイントークンで配色を上書きできることを確認する。

## Pros and Cons of the Options

### assistant-ui

* Good, because オーナー指定、チャット UI 専用
* Neutral, because 音声連携は要確認

### 自前のチャット UI

* Good, because 完全に制御できる
* Bad, because 実装・保守コスト

### 他のチャット UI ライブラリ

* Neutral, because 本調査では比較していない

## More Information

* <https://www.assistant-ui.com/>
