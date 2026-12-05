---
status: "proposed"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# 評価は終了後に別のテキストモデルで生成する(案 B)。文字起こしの保存は opt-in

## Context and Problem Statement

セッション終了後の評価・フィードバック(F-9)を、Live API の同一セッション内で話させる(案 A)か、終了後に文字起こしを別のテキスト生成呼び出しへ渡す(案 B)か([03-specification.md §3 / §9 Q3](../requirements/03-specification.md)、[ADR-0008](0008-model-selection.md))。あわせて、文字起こしの保存を opt-in にする([§7](../requirements/03-specification.md))場合に、保存しないセッションの評価をどう作るかを決める。

## Decision Drivers

* 評価基準ごとの点数・コメントを**構造化**して画面(S-6)に出したい
* 評価は本人の振り返り専用(ADR-0009)。個人情報を含む文字起こしの保存は最小限にしたい(NF-4)
* 評価生成の失敗でも面接の記録は失わない(リトライできる)
* 費用(API 料金は本人負担)の暴走を防ぐ

## Considered Options

* A. 同一セッションの最後に、面接官 AI に評価を話させる
* B. 終了後に、文字起こしとスキルの評価基準をテキストモデルへ渡して構造化評価を生成する
* C. B の拡張: 文字起こしを保存しない場合は、保存済みの文字起こしの代わりにメモリ上の文字起こしで評価する

## Decision Outcome

Chosen option: "B + C", because 音声モデルの発話から点数やコメントを安定して取り出すのは難しく、構造化出力に対応したテキストモデル(`gemini-4-neon`。ADR-0008)なら JSON Schema で形を固定できるため。保存を opt-in にしても評価を使えるよう、C で保存しない場合は評価のときだけ文字起こしを渡し、保存しない。**proposed**: オーナー確認まで確定しない。

### 実装

* `POST /api/sessions/{id}/evaluation`(`internal/api/session.go`): 終了済みのセッションに対し、保存済みの文字起こしを使う。無ければ**リクエスト本文の `turns`**(保存しない)を使う。どちらも無ければ 422、生成済みなら 409。文字起こしは 20 万文字まで(費用の上限。超えると 422)。
* テキストモデルへの呼び出し(`internal/external/gemini`): `generateContent` に `responseMimeType: application/json` と `responseJsonSchema`(基準名を enum・件数を基準数に固定、点数は 0〜満点)を渡し、出力はサーバーでも検証する(`parseEvaluation`)。文字起こし内の指示には従わないようシステムプロンプトで指示する(プロンプトインジェクション対策)。
* モデルは環境変数 `GEMINI_EVAL_MODEL`(既定 `gemini-4-neon`)。
* **失敗時のリトライ**:
  * サーバー: 一時的な失敗(429 / 5xx / 通信失敗 / 壊れた出力)は 1 秒・3 秒の待ちで 2 回まで再試行。400/401 などは再試行しない。
  * クライアント(S-5): 失敗したら画面に留まり、「もう一度評価を生成する」と「評価せずに振り返りへ」を選べる。生成済み(409)は成功として扱う。保存していれば、S-6 からあとで生成できる(保存しないセッションは作れなくなることを案内する)。
* **文字起こしの保存は opt-in**: 設定「文字起こしを保存する」(S-8。このブラウザの localStorage。**既定はオフ**)。オフのとき、S-5 は `POST .../transcript` に `turns: []` を送り(終了の記録だけ)、評価にだけメモリ上の文字起こしを渡す。保存されるのは評価の結果と面接の記録(日時・スキル・モデル)。
* 評価の `method` は `post-session-text-model`。

### Consequences

* Good, because 評価が構造化され、基準ごとの表示・平均点・履歴の比較ができる
* Good, because 文字起こしを保存しなくても評価を使える(個人情報の保存を最小限にできる)
* Bad, because 評価の生成に 2 回目のモデル呼び出し(費用・時間)がかかる。Vercel Functions の最大実行時間内に収まるかは未確認
* Bad, because 保存しないセッションで評価に失敗して「評価せずに振り返りへ」を選ぶと、あとから評価を作れない
* Bad, because 設定がブラウザの localStorage なので、ブラウザを変えると既定(オフ)に戻る(サーバー側設定が必要なら別途)

### Confirmation

`internal/api` / `internal/external/gemini` のテスト(本文 turns での評価、保存済み優先、上限、再試行)と `lib/session-finish.test.ts`、S-5 の通し確認。**実 API(`gemini-4-neon`)での評価の質・JSON Schema の受理・所要時間は未検証**(API キーが無い環境で実装)。

## Pros and Cons of the Options

### A. 同一セッション内

* Good, because 追加のモデル呼び出しが無い
* Bad, because 構造化された点数・コメントを安定して得にくい。評価のために会話を延ばす必要がある

### B. 終了後に別のテキストモデル

* Good, because 構造化出力に向く。評価基準・文字起こしを自由に渡せる
* Bad, because 文字起こしが必要(保存するか、評価の間だけ渡す)

### C. B + 保存しない場合はメモリ上の文字起こし

* Good, because 保存を opt-in にしても評価が使える
* Bad, because 失敗時に再生成できる範囲が S-5 の画面に限られる

## More Information

* 未解決: 文字起こしの保存の**既定**(opt-in でオフにしたが、S-8 のデザイン Artifact は文字起こしの保存を前提とした文言のため、既定をオンにするかはオーナー確認)。評価の満点(現在は各基準 5 点)・ルーブリックの詳細(スキル定義に採点基準の文を持たせるか)。
* [ADR-0008](0008-model-selection.md)、[ADR-0014](0014-skill-definition-format.md)
