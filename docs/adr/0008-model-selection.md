---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# 使用モデル: gemini-4-neon(オーナー指定)の位置づけと Live 用モデル

## Context and Problem Statement

オーナーから「Gemini Live API の採用モデルは `gemini-4-neon`」との指定があった。公式ドキュメントでこの指定が成立するか、音声対話用と評価用にどのモデルを使うかを整理する。

## Decision Drivers

* オーナー指定(`gemini-4-neon`)を尊重する
* リアルタイム音声対話は必須([01-problem-and-needs.md](../requirements/01-problem-and-needs.md))
* API 料金は本人負担のため、コストを把握する
* 個人情報を送るため、データが製品改善に使われない構成にしたい

## Considered Options

* A. `gemini-4-neon` を Live API の音声対話モデルとして使う
* B. 音声対話は Live API 対応モデル(例: `gemini-4-live`)、`gemini-4-neon` は評価生成などのテキスト処理に使う
* C. 音声対話は Live API 対応モデルのみを使い、`gemini-4-neon` は使わない

## Decision Outcome

Chosen option: "B. 音声対話は Live API 対応モデル、`gemini-4-neon` は評価生成などのテキスト処理に使う", because 公式ドキュメント(2026-12-03 確認)で `gemini-4-neon` は **Live API 非対応**と記載されているため、A は成立しない見込みであり、B ならオーナー指定のモデルを活かせるため。**proposed**: オーナーへの確認事項(下記)が解決するまで確定しない。

### 公式ドキュメントで確認できた事実

出典: <https://ai.google.dev/gemini-api/docs/models/gemini-4-neon>、<https://ai.google.dev/gemini-api/docs/pricing>、<https://ai.google.dev/gemini-api/docs/live-api/capabilities>

| モデル | 確認できたこと |
|---|---|
| `gemini-4-neon` | 実在(モデルコード `gemini-4-neon`)。入力: テキスト/画像/動画/音声/PDF、**出力: テキストのみ**。「Audio generation」は非対応、「**Live API**」は **Not supported**。コンテキスト 1,048,576 トークン。Free tier なし。料金: 入力 $3.00 / 出力 $15.00 per 1M tokens |
| `gemini-4-live` | Live API 用のリアルタイム音声モデル。音声入力 $3.00/1M tokens(または $0.005/分)、音声出力 $12.00/1M tokens(または $0.018/分)、テキスト入力 $0.75 / 出力 $4.50。Free tier あり(ただし製品改善に利用される)、Paid tier は利用されない |
| Live API の比較表 | Gemini 4 Live / 3.8 Live / 3.8 Live Extended Thinking / 3.1 Flash Live Preview / 2.5 Flash Live Preview。`gemini-4-neon` は含まれない |

### Vertex AI での確認(2026-12-06。上記の表は AI Studio(ai.google.dev)の情報)

本番で Live 接続が上流の close code 1008(`Publisher model projects/…/locations/global/publishers/google/models/gemini-4-live was not found`)で閉じた。`gemini-4-live` は AI Studio の Live API 比較表の ID であり、**Vertex AI には存在しない**。

出典: <https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api>、<https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-8-live>、同 `/models/gemini/4-neon`、<https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api/start-manage-session>

| モデル | Vertex AI での確認結果 |
|---|---|
| `gemini-3.8-live` | Live API 対応・GA・**推奨**。ロケーションは Multi-region `us` / `eu`、`us-central1`、`asia-south1`。**`global` は対象外** |
| `gemini-live-2.5-flash-native-audio` | Live API 対応・GA。推奨 |
| `gemini-4-neon` | GenerateContent API 対応・**Gemini Live API は Not supported**。リージョンは `global` / `us` / `eu`(評価生成に使える) |
| `gemini-4-live` | Vertex のモデル一覧・Live API の対応モデルに無い(`models/gemini/4-live` は 404) |

WebSocket のエンドポイントは `wss://{LOCATION}-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent`、`setup.model` は `projects/{PROJECT}/locations/{LOCATION}/publishers/google/models/{MODEL_ID}`(実装と一致)。

**変更**: Live の既定を `gemini-3.8-live`(`GEMINI_LIVE_MODEL`)、Live のロケーションを `us-central1`(`GCP_LIVE_LOCATION`)にした。評価生成は `gemini-4-neon` @ `GCP_LOCATION`(既定 global)のまま。

### 評価生成(#12)

* `gemini-4-neon` を終了後のテキスト生成に使い、`responseJsonSchema` で構造化出力にする([ADR-0016](0016-evaluation-after-session.md))。`GEMINI_EVAL_MODEL` で変更できる。Vertex AI の同名モデルでの JSON Schema の受理・評価の質は確認済み(オーナー)。

### オーナーへの確認事項

* `gemini-4-neon` を Live API に使う意図だった場合、現在の公式ドキュメントでは非対応。**音声対話用の Live 対応モデル(`gemini-4-live` など)へ変更してよいか。**
* `gemini-4-neon` を評価生成(終了後に文字起こしを渡してフィードバックを生成)に使う案でよいか。
* 日本語での面接対話品質・遅延は未評価(初期実装で確認)。料金・モデル提供状況は変わりうるため実装時に再確認。

### Consequences

* Good, because オーナー指定のモデルをテキスト処理で活かせる
* Good, because Live 用モデルは公式に Live API 対応と記載されたものを選べる
* Bad, because 2 種類のモデルを使うため、コスト・設定が増える
* Bad, because 評価を同一セッションで出す案(案 A)を採らない場合のみ Neon が必要になる

### Confirmation

初期実装の中で Live 対応モデルを用いた日本語面接、Neon による評価生成を実際に呼び出して確認する。月間コストを見積もり、上限・アラートを設定する。

## Pros and Cons of the Options

### A. gemini-4-neon を Live API で使う

* Good, because オーナー指定どおり
* Bad, because 公式ドキュメント上、Live API 非対応・音声出力なし

### B. Live 用モデル + Neon を評価に使う

* Good, because 指定モデルを活かし、機能要件も満たせる
* Bad, because モデルが 2 つになる

### C. Live 用モデルのみ

* Good, because 構成が単純
* Bad, because オーナー指定のモデルを使わない

## More Information

* [ADR-0003](0003-gemini-live-api.md)(Live API の採用)、[03-specification.md §3, §8](../requirements/03-specification.md)
