---
status: "superseded by ADR-0010"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# インフラは Cloud Run + TiDB + Cloudflare R2 とする

## Context and Problem Statement

アプリのホスティング先、構造化データの保存先、録音などのオブジェクトの保存先をどうするか。オーナーから「Cloud Run + TiDB + Cloudflare R2」の指定がある。

## Decision Drivers

* オーナー指定(Cloud Run、TiDB、Cloudflare R2)
* 個人利用のため、運用コストと運用負荷を小さくしたい
* Next.js(Go Route Handlers を含む)をコンテナとして動かせること
* 個人情報(プロフィール・文字起こし・録音)を扱うため、保存先のアクセス制御ができること

## Considered Options

* Cloud Run + TiDB + Cloudflare R2
* Vercel + 他の DB / ストレージ
* 自前 VM / その他

## Decision Outcome

Chosen option: "Cloud Run + TiDB + Cloudflare R2", because オーナー指定のため。役割分担は次のとおり。

| 要素 | 役割 |
|---|---|
| Cloud Run | Next.js(Go Route Handlers を含む)のコンテナ実行 |
| TiDB | プロフィール、スキル、セッション履歴、文字起こし、評価 |
| Cloudflare R2 | 録音などのオブジェクト(録音保存を採用する場合のみ) |

全体図は [03-specification.md §1](../requirements/03-specification.md) の mermaid 図。

### 要確認(推測しない)

* **Go Route Handlers(experimental)が Cloud Run で動作するか**: Turbopack が生成するネイティブ実行ファイルをコンテナ内でどう扱うか、ビルドに Go ツールチェーンが必要か。公式ブログに記載なし([ADR-0002](0002-nextjs-with-go-route-handlers.md))。
* TiDB の利用形態(TiDB Cloud のプラン等)、Cloud Run からの接続方法、接続数・コールドスタートの影響。
* R2 のアクセス方式(署名付き URL、バケットは非公開)。録音を採用する場合のみ。
* Cloud Run の WebSocket・長時間リクエストの上限(サーバープロキシ案 B を採る場合のみ関係。[ADR-0005](0005-live-api-connection-and-auth.md))。

### Consequences

* Good, because コンテナで動かせ、リクエストがなければゼロ台にスケールダウンして個人利用のコストを抑えられる(設定次第)
* Good, because R2 は S3 互換のため署名付き URL 等の既存の手法を使える見込み
* Bad, because 構成要素が 3 サービス(Google Cloud / TiDB / Cloudflare)に分かれ、アカウント・課金・秘密情報の管理が増える
* Bad, because 上記「要確認」が未解決のうちはデプロイ設計が仮置きになる

### Confirmation

PoC で、Go Route Handler を含む Next.js を Cloud Run にデプロイし、TiDB 接続・エフェメラルトークン発行を確認する。結果で本 ADR を更新する。

## Pros and Cons of the Options

### Cloud Run + TiDB + Cloudflare R2

* Good, because オーナー指定、コンテナ、従量課金
* Bad, because 3 サービスの管理、Go Route Handlers の動作未確認

### Vercel + 他

* Good, because Next.js との親和性
* Bad, because Go Route Handlers の動作未確認(同様)、オーナー指定に反する

### 自前 VM

* Bad, because 運用負荷が大きく、オーナー指定に反する

## More Information

* 関連: [ADR-0002](0002-nextjs-with-go-route-handlers.md)、[ADR-0009](0009-personal-use-scope.md)
