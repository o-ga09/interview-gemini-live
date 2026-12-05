---
status: "proposed"
date: 2026-12-03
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

### 実装結果(#10。2026-12-05 に公式 docs を再確認)

出典: <https://ai.google.dev/gemini-api/docs/models/gemini-4-live>、<https://ai.google.dev/gemini-api/docs/models/gemini-4-neon>、<https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens>

* `gemini-4-live`: モデルページに「統一されたリアルタイム音声モデル(Gemini Live API)」、出力は Text と Audio、Audio generation・Function calling 対応と記載。**Live 用の既定モデルに採用**。
* `gemini-4-neon`: モデルページで **Live API は Not supported**、Structured outputs は supported。評価生成(テキスト・構造化出力)には使えるが、Live には使えない。
* モデル名は**環境変数**で変更できる: `GEMINI_LIVE_MODEL`(既定 `gemini-4-live`)と `GEMINI_EVAL_MODEL`(既定 `gemini-4-neon`)。名前をコードに固定せず、Live 非対応モデルを `GEMINI_LIVE_MODEL` に入れた場合は Gemini API 側がトークン発行 or 接続で拒否する(未検証)。
* トークンでモデルを固定する(`bidiGenerateContentSetup.model` + `fieldMask`)ので、ブラウザは別モデルに接続できない。
* 評価生成(#12): `gemini-4-neon` を終了後のテキスト生成に使い、`responseJsonSchema` で構造化出力にする([ADR-0015](0015-evaluation-after-session.md))。`GEMINI_EVAL_MODEL` で変更できる。実 API での評価の質・JSON Schema の受理は**未検証**。
* 声: スキルの `voice`(A/B)を prebuilt voice(A=`Charon`、B=`Zephyr`)に対応付け、`languageCode` は `ja-JP`。日本語での聞こえ方・品質は**未検証**(API キーが無い環境で実装したため)。
* **未検証**: 実 API でのトークン発行・接続・日本語面接の品質・遅延。オーナーが手元のキーで確認する手順は [README](../../README.md#gemini-live-api-を試すエフェメラルトークン発行)。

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
