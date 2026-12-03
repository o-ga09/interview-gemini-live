---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# ADR の記録形式に MADR 4.0 を採用する

## Context and Problem Statement

技術選定(フレームワーク、API、UI ライブラリ等)の理由と代替案を後から追えるようにしたい。どの形式で Architecture Decision Record を残すか。

## Decision Drivers

* 軽量で、Markdown としてリポジトリ内で完結する
* 選択肢の比較と結果(Consequences)が構造化される
* 公式のテンプレートがあり、独自ルールを増やさずに済む

## Considered Options

* MADR 4.0(Markdown Architectural Decision Records)
* Nygard 形式(Title / Status / Context / Decision / Consequences)
* ADR を残さない(README や Issue に散在させる)

## Decision Outcome

Chosen option: "MADR 4.0", because 選択肢ごとの Pros/Cons と Decision Drivers を標準構造で書け、公式テンプレートに従うだけで運用できるため。

テンプレートは [0000-template.md](0000-template.md)(MADR 4.0 の full 形式)。見出しは MADR 公式の英語構造に準拠し、**本文は日本語**で書く。

### Consequences

* Good, because 比較検討の過程が残り、後からの見直し(superseded)が容易になる
* Good, because テンプレートが固定されレビュー観点が揃う
* Bad, because 小さな決定にも full 形式は重い(任意要素は削除してよい)

### Confirmation

新規 ADR が [0000-template.md](0000-template.md) から作られ、[README.md](README.md) の一覧に追記されていること(レビューで確認)。

## More Information

* MADR: <https://adr.github.io/madr/>
* ステータス値: `proposed` / `accepted` / `rejected` / `deprecated` / `superseded by ADR-NNNN`
