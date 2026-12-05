---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# インフラは Vercel + Neon(Vercel Marketplace)+ Cloudflare R2 とする

## Context and Problem Statement

[ADR-0007](0007-infrastructure-cloud-run-tidb-r2.md)(Cloud Run + TiDB + R2)を見直し、ホスティング・構造化データ・オブジェクトの保存先を決め直す。オーナーの決定は「Cloud Run は使わない。Next.js を Vercel にデプロイし、DB は Vercel Marketplace 経由の **Neon(Postgres)** を使い、オブジェクトは Cloudflare R2(採用時のみ)。TiDB は使わない」。DB 製品は後に Neon(Postgres)に決定した。

## Decision Drivers

* オーナーの決定(Vercel、Vercel Marketplace 経由の Neon、R2。Cloud Run と TiDB は不採用)
* 個人利用([ADR-0009](0009-personal-use-scope.md))のため、運用コストと運用負荷を小さくしたい
* Next.js 16.5(Go Route Handlers を含む、[ADR-0002](0002-nextjs-with-go-route-handlers.md))をデプロイできること
* 個人情報(プロフィール・文字起こし・録音)を扱うため、アクセス制御ができること
* Live API 接続方式([ADR-0005](0005-live-api-connection-and-auth.md))と矛盾しないこと

## Considered Options

* Vercel + Neon(Vercel Marketplace) + Cloudflare R2
* Cloud Run + TiDB + Cloudflare R2([ADR-0007](0007-infrastructure-cloud-run-tidb-r2.md)。不採用)

DB 製品(Vercel Marketplace のストレージ連携)は下記を検討し、**Neon に決定**した。Marketplace のストレージ連携は全プランで利用でき、Vercel Postgres は終了し既存分は Neon へ移行済みと公式に記載されている([Marketplace storage](https://vercel.com/docs/marketplace-storage))。

* Neon(Postgres)【採用】
* Supabase(Postgres)
* Prisma Postgres
* AWS Aurora Postgres
* Upstash Redis 等の KV(構造化データの主 DB には不向きと考える。補助用途のみ)

## Decision Outcome

Chosen option: "Vercel + Vercel Marketplace の DB(Neon)+ Cloudflare R2", because オーナーの決定のため。役割分担は次のとおり。

| 要素 | 役割 |
|---|---|
| Vercel | Next.js(Go Route Handlers を含む)のビルド・実行(Vercel Functions) |
| Neon(Postgres、Vercel Marketplace 経由)| プロフィール、スキル、セッション履歴、文字起こし、評価 |
| Cloudflare R2 | 録音などのオブジェクト(録音保存を採用する場合のみ) |

**DB 製品は Neon(Postgres)に決定**(オーナー決定)。理由は、Vercel Postgres の移行先として Vercel が案内している点と、サーバーレス関数からの利用が前提の製品である点。論理モデル([03-specification.md §5](../requirements/03-specification.md))は RDB 前提で、Postgres で実装する。スキーマ・マイグレーション方針と Go からの接続(pgx 等、接続プーリング)は [Issue #6](https://github.com/o-ga09/interview-gemini-live/issues/6) で扱う。

> 追記(2026-12-04): 接続方式・マイグレーション方針は [ADR-0011](0011-neon-connection-and-migrations.md)(proposed)、個人情報・保存期間・スナップショットの方針案は [ADR-0012](0012-personal-data-retention-and-snapshot.md)(proposed)に記録した。本 ADR の決定内容は変更していない。

> 追記(2026-12-05): デプロイ手順・環境変数一覧は [docs/deploy.md](../deploy.md)。R2 は録音採用時のみで、署名付き URL の発行(`internal/external/r2`、標準ライブラリのみの SigV4 実装)を下地として用意した。バケットは非公開、ブラウザが署名付き URL で直接 PUT/GET する方針(下の「要確認」のうち R2 のアクセス方式は、この方針案で具体化した。録音の採否は仕様 §9 Q7 で未決定)。本 ADR の決定内容は変更していない。

全体図は [03-specification.md §1](../requirements/03-specification.md) の mermaid 図。

### Live API 接続方式(ADR-0005)への影響

* Vercel Functions は WebSocket を受け付けると公式に記載があるが、接続は関数の最大実行時間に達すると閉じられる(Hobby 300 秒 / Pro 800 秒、公式 docs の記載。上限値は変わりうるため実装前に再確認)。
* したがって **ブラウザ直結 + エフェメラルトークン(ADR-0005 推奨案 A)と相性が良い**。音声ストリームは Vercel を通らず、関数はトークン発行などの短い HTTP 処理のみになる。
* サーバープロキシ案 B(Go Route Handler が WebSocket を中継)は、上記の最大実行時間と、Go Route Handlers の WebSocket 対応(公式ブログに記載なし)の二重の制約を受けるため、Vercel では推奨しない。
* **更新(2026-12-05)**: オーナー決定で認証を OIDC にしたため案 A は採らず、案 B をプロキシだけ TypeScript の Route Handler で実装する(Go Route Handler は WebSocket 未対応と公式 docs で確認)。最大実行時間で切れる前提で再接続する。詳細は [ADR-0005](0005-live-api-connection-and-auth.md) の更新を参照。

### 要確認(推測しない)

* **Go Route Handlers(experimental)が Vercel 上で動作するか**: Next.js 16.5 のブログには Go Route Handlers の記載はあるが、Vercel でのビルド・実行の可否は未確認。Vercel の Go ランタイム(`/api` 配下の `.go` ファイルや `main.go` の HTTP サーバー、Beta)は別の仕組みであり、`route.go` と同一とは確認できていない([Go runtime](https://vercel.com/docs/functions/runtimes/go))。非対応だった場合は、TypeScript Route Handlers への退避(ADR-0002 の方針)か、Vercel の Go ランタイムによる `/api` 実装を検討する。
* Vercel Functions の最大実行時間・メモリ・リージョンの現行値と、料金プラン(Hobby か Pro か)。
* Neon の接続方法(Go ドライバ pgx 等、接続プーリング・TLS)、ローカル開発環境、スキーマ・マイグレーション方針、無料枠と料金(Issue #6)。
* R2 のアクセス方式(署名付き URL、バケットは非公開)。録音を採用する場合のみ。
* 公開 URL のアクセス制御の方式(Vercel のデプロイ保護、共有シークレット、Cloudflare Access 等)。ADR-0009。

### Consequences

* Good, because Next.js との親和性が高く、デプロイ・プレビュー・環境変数管理が単純になる
* Good, because Marketplace 経由で DB の請求・環境変数連携が Vercel 側に寄る
* Good, because 構成要素が Vercel(+ DB 提供元)と R2 に減り、Cloud Run 案より管理対象が少ない
* Bad, because 「Go Route Handlers が Vercel で動くか」が未確認で、動かなければ実装方針が変わる
* Bad, because 関数の最大実行時間があるため、長時間処理(評価生成など)は時間内に収める設計が必要
* Bad, because スキーマ・接続方式(プーリング等)が未設計(Issue #6 で扱う)

### Confirmation

初期実装の最初のステップで、Go Route Handler(POST・環境変数)を含む Next.js を Vercel にデプロイして動作を確認し、DB 接続・エフェメラルトークン発行まで通す。結果で本 ADR を更新する。なお PoC Issue(#2、#3)は不要とされ close 済み。

## Pros and Cons of the Options

### Vercel + Neon(Vercel Marketplace)+ Cloudflare R2

* Good, because オーナーの決定、Next.js との親和性、管理対象が少ない
* Bad, because Go Route Handlers の Vercel 動作が未確認、関数の最大実行時間の制約

### Cloud Run + TiDB + Cloudflare R2

* Good, because コンテナで動かせ、実行時間の制約が緩い
* Bad, because オーナーの決定に反する。3 サービスの管理、Dockerfile・CI/CD の用意が必要

## More Information

* 置き換える ADR: [ADR-0007](0007-infrastructure-cloud-run-tidb-r2.md)
* 関連: [ADR-0002](0002-nextjs-with-go-route-handlers.md)、[ADR-0005](0005-live-api-connection-and-auth.md)、[ADR-0009](0009-personal-use-scope.md)
* 出典: [Vercel Functions の制限](https://vercel.com/docs/functions/limitations)、[Marketplace storage](https://vercel.com/docs/marketplace-storage)、[Next.js 16.5](https://nextjs.org/blog/next-16-5)
