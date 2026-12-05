---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# 個人利用を前提とし、マルチユーザー・共有・課金プランを対象外とする

## Context and Problem Statement

アプリの利用者の範囲(誰が使うか、提供形態、結果の共有)によって、認証、データモデル、コスト、プライバシーの設計が大きく変わる。どこまでを対象にするか。

## Decision Drivers

* オーナーの回答: 自分自身が使う、転職面接が主、日本語のみ
* API 利用料は本人負担
* 実装・運用の複雑さを抑えたい

## Considered Options

* 個人利用(単一利用者)を前提とする
* 複数ユーザー向けサービス(アカウント・プラン・共有)として設計する

## Decision Outcome

Chosen option: "個人利用を前提とする", because オーナーが「自分自身が使う」「複数ユーザー/アカウント前提にしない」「無料/有料プランは対象外」「評価結果の共有機能は作らない」と回答したため。

決定の内容:

* 対象ユーザーは本人、主用途は転職面接。言語は日本語のみ(英語面接は対象外)。
* リアルタイム音声対話を必須とする(テキストのみモードは作らない)。
* アカウント・ユーザーテーブルは持たない。評価・履歴は本人の振り返り専用で、共有機能は作らない。
* 提供形態(無料/有料プラン)・課金機能は対象外。API 利用料は本人が負担する。

### Consequences

* Good, because ユーザー管理・課金・共有に関する実装・規約対応が不要になる
* Good, because データモデルが単純になる(User なし)
* Bad, because 将来の複数ユーザー化には、データモデル・認証・コスト按分の見直しが必要になる
* Bad, because 公開 URL の Vercel デプロイを無防備にするとトークン発行で他人の利用分が課金されるため、最小限のアクセス制御が別途必要(Google ログイン + 許可メールアドレス 1 件で実装した。[ADR-0013](0013-google-login-single-owner.md)、[03-specification.md §9 Q1](../requirements/03-specification.md))

### Confirmation

要件・仕様に、アカウント機能・共有機能・課金機能が含まれていないことをレビューで確認する。

## Pros and Cons of the Options

### 個人利用を前提とする

* Good, because 単純、オーナーの回答に一致
* Bad, because 将来の拡張に作り直しが必要

### 複数ユーザー向けサービスとして設計する

* Good, because 拡張性
* Bad, because 範囲が大きくなり、オーナーの回答に反する

## More Information

* 関連: [ADR-0010](0010-infrastructure-vercel-marketplace-db-r2.md)、[ADR-0005](0005-live-api-connection-and-auth.md)
