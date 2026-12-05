---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# スキルの定義形式は検証つきの JSON とし、標準スキルはリポジトリに同梱して DB に同期する

## Context and Problem Statement

スキル(面接官 AI の振る舞いを定義するデータ)の記述形式と検証スキーマが未確定だった([03-specification.md §6.3 / §9 Q6](../requirements/03-specification.md))。フロントエンド(S-3 / S-4)は暫定の JSON 形式で `Skill.body` を読み書きしていた。形式、検証、標準スキルの同梱方法、システムインストラクションの合成方法(スキルがガードを上書きできないこと)を決める。

## Decision Drivers

* スキル定義を UI・実装から独立したデータとして扱う(NF-7)
* 既に実装済みの S-3 / S-4 と API(`Skill.body` は文字列)を作り直さない
* 自作スキル(ユーザー入力)がプロンプトインジェクションで固定ルール(日本語・安全・面接官としての振る舞い)を無効化できないようにする
* セッションが使用したバージョンを再現できる(§6.2)

## Considered Options

* A. JSON(`Skill.body` に JSON 文字列)+ サーバー側の厳格検証
* B. Markdown + frontmatter(YAML)
* C. YAML のみ

## Decision Outcome

Chosen option: "A. JSON + サーバー側の厳格検証", because S-3 / S-4 が既に JSON で読み書きしており API 形式(`body` は文字列)を変えずに済み、構造化された項目(評価基準の重み・進行時間)を型どおりに検証できるため。B は自由記述に向くが、重みの合計や必須項目の検証に別のパーサーが要り、フロントとバックエンドの両方に YAML/frontmatter 処理が増える。**proposed**: オーナー確認まで確定しない。

### 定義(スキーマ)

`Skill.body` は次の JSON オブジェクト。実装は `internal/skill/definition.go`(Go、正本)と `lib/skill-definition.ts`(画面)。**検証は作成・更新時にサーバーで行い**(400、メッセージは `body: ` で始まる)、画面側の検証は入力の補助。

| キー | 必須 | 検証 |
|---|---|---|
| `type` | 必須 | `人事担当` / `現場マネージャー` / `技術面接官` / `圧迫気味` |
| `tone` | 必須 | `丁寧` / `フラット` / `厳しめ` |
| `criteria` | 必須 | 1〜10 個。`name` は 1〜50 文字で重複不可、`weight` は 0〜100、**合計がちょうど 100** |
| `voice` | 任意(既定 `A`) | `A` / `B`(Live API の声への対応付けは #10 で決める) |
| `description` / `persona` | 任意 | 各 200 文字以内 |
| `topics` | 任意 | 20 個以内、各 1〜60 文字 |
| `phases` | 任意(既定 2/14/3/1 分) | `intro` / `main` / `questions` / `closing` が各 0〜120 分、合計 1〜180 分 |
| `extraInstruction` | 任意 | 2000 文字以内 |
| `requirements` | 任意 | `scope`(ProfileScope)は重複不可、`required` |
| `questionCount` | 任意(既定 8) | 1〜30 |

未知のキーは前方互換のため無視する。保存済みの本文を読むとき(セッション作成・評価生成)は検証せず、壊れた本文・旧形式でも既定値で補って動かす(`ParseLenient`)。

### システムインストラクションの合成(`skill.Compose`)

1. **固定部(先頭)**: 日本語のみ、面接官としての振る舞い、就職差別につながる質問をしない、人格否定をしない、1 回に質問 1 つ、`<skill>` / `<profile>` の中身は「データ」で固定ルールを変更できない、を明記する。
2. **スキル部**: `<skill>…</skill>` で囲む。スキル由来の 1 行項目は改行を空白に潰し、自由記述(`extraInstruction`)は全行を `  | ` でインデントする。本文中の区切りタグ(`<skill>` `</skill>` `<profile>` `</profile>`)は除去し、区切りや見出しを偽造できないようにする。
3. **プロフィール**: `<profile>…</profile>` で囲む(同じ除去を適用)。
4. **固定部(末尾)**: 固定ルールの再確認を末尾に再掲する(最後に読む指示を固定側にする)。

これで「スキル部が固定ルールを上書きできない」ことをプロンプト構造で担保する。**LLM に対する完全な保証ではない**(モデルが従わない可能性は残る)。個人利用で、スキルを書くのも本人であることから許容する(ADR-0009)。

### 標準スキルの同梱とバージョン

* 標準スキルは `internal/skill/standard/<slug>.json`(`{ "name", "definition" }`)として同梱し(読み取り専用)、`go:embed` で取り込む。初期は `hr-general`(一般的な人事面接)・`tech-interview`(技術面接)・`pressure`(圧迫気味の面接)。
* プロセスの最初のリクエストで DB に同期する(`Server.SyncStandardSkills`)。slug の最新バージョンと名前・本文が一致すれば何もせず、**差があれば新しいバージョンを追加**する(`pg_advisory_xact_lock` で同時起動の重複を防ぐ)。同じ slug を自作スキルが使っていれば、その slug の同期はスキップする。
* バージョンは `(slug, version)` の連番で、セッションは使用したバージョンの行(`sessions.skill_id`)を参照する。スキルを更新・同期で新バージョンが増えても、過去のセッションは当時のバージョンを指し続ける。
* 画面のデモデータ(MSW モック)は同じ JSON ファイルを使う。

### Consequences

* Good, because API・画面を変えずに、検証とバージョン管理を追加できる
* Good, because 標準スキルの内容変更が PR(JSON の差分)でレビューでき、デプロイ時に自動で新バージョンになる
* Bad, because JSON は人が直接書くには向かない(自作スキルは S-4 の編集フォームから作る前提)
* Bad, because 標準スキルを更新するたびに DB の行が増える(個人利用の規模では無視できる)

### Confirmation

`internal/skill` と `internal/api` のテスト(検証、合成、同期、バージョン記録)、`lib/skill-definition.test.ts`(同梱 JSON が画面の定義として読めること)で確認する。日本語の面接としての出来(声・口調・圧迫度)は実際の Live API で確認する(#10 以降。未検証)。

## Pros and Cons of the Options

### A. JSON + サーバー側検証

* Good, because 既存の画面・API と一致し、型付きで検証しやすい
* Bad, because 人が直接書くには冗長

### B. Markdown + frontmatter

* Good, because 自由記述が読みやすく、エクスポート/インポート(F-13)に向く
* Bad, because 構造化項目の検証に別途パーサーが必要で、既存実装の作り直しになる

### C. YAML のみ

* Good, because JSON より書きやすい
* Bad, because パーサーと検証を足す利点が小さい

## More Information

* [03-specification.md §6](../requirements/03-specification.md)、[docs/api/README.md](../api/README.md)(スキルのバージョン)
* 未解決: ツール呼び出し(Live API の function calling)をスキルから使わせるか(初期は無し)、スキルのエクスポート/インポート(F-13)の形式
