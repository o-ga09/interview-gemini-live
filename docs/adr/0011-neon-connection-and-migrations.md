---
status: "proposed"
date: 2026-12-04
decision-makers: o-ga09
consulted:
informed:
---

# Neon への接続は GORM(pgx ドライバ)+ Neon の pooled 接続(小さなクライアントプール)、マイグレーションは sql-migrate(direct 接続)とする

## Context and Problem Statement

[ADR-0010](0010-infrastructure-vercel-marketplace-db-r2.md) で DB は Neon(Postgres)に決まった。Go(Route Handlers、[ADR-0002](0002-nextjs-with-go-route-handlers.md))から、Vercel Functions のようにインスタンス数が増減する環境で、接続数を枯渇させず・TLS で・秘密を漏らさずに接続する方式と、スキーマ変更(マイグレーション)の管理方法を決める。[Issue #6](https://github.com/o-ga09/interview-gemini-live/issues/6)。

## Decision Drivers

* Neon 公式の指針(serverless 向けの接続プーリング): アプリは pooled(`-pooler`)接続、マイグレーションは direct 接続
* サーバーレスでは「接続数 = 同時インスタンス数 × クライアントプールサイズ」になるため、プールは小さくする
* 個人利用([ADR-0009](0009-personal-use-scope.md))で運用負荷を小さくしたい
* Go のみで完結し、ローカル・CI・Vercel のどこでも同じ手順で動くこと
* 接続文字列(パスワード入り)をログ・エラーに出さない(NF-9)

## Considered Options

接続:

* GORM(`gorm.io/gorm` + `gorm.io/driver/postgres`、ドライバは pgx v5)+ Neon の pooled 接続【オーナー決定】
* pgx v5 + `pgxpool` を直接使う(初版の実装。GORM 採用により置き換え)
* Neon の serverless driver(HTTP/WebSocket)。公式 docs では JavaScript 向けとして案内されており、Go からの利用は未確認のため見送り
* direct 接続のみ(プーラーなし)

マイグレーション:

* sql-migrate(`github.com/rubenv/sql-migrate`)【オーナー決定】
* goose(初版の実装。sql-migrate に置き換え)
* golang-migrate
* Atlas
* ORM 付属(GORM AutoMigrate 等)

## Decision Outcome

### 接続

* ORM は **GORM**(オーナー決定)。ドライバは `gorm.io/driver/postgres`(内部で pgx v5)。`pgx/stdlib` の `*sql.DB` を GORM に渡し、プールサイズ・寿命は `database/sql` の `SetMaxOpenConns` 等で設定する。マイグレーションも同じ `pgx/stdlib` の `*sql.DB` を使う。
* GORM は `AutoMigrate` を使わない(スキーマは sql-migrate の SQL が唯一の定義)。`TranslateError: true` で一意制約違反を `gorm.ErrDuplicatedKey` に変換し、`DisableAutomaticPing: true` で初期化時に接続しない(接続は最初のクエリで遅延)。ロガーは Silent にし、SQL のパラメータ値(個人情報を含みうる)をログに出さない(NF-9)。
* アプリ実行時は **pooled 接続**(環境変数 `DATABASE_URL`、ホスト名に `-pooler`)。Neon 公式は PgBouncer(transaction mode、最大 10,000 クライアント接続)で、serverless / connection-per-request には pooled を使うよう案内している([Connection pooling](https://neon.com/docs/connect/connection-pooling)、[Serverless connection pooling](https://neon.com/docs/guides/serverless-connection-pooling))。
* **クライアント側プールは小さく**(既定 `MaxConns=2`、`DATABASE_MAX_CONNS` で変更)。公式は serverless で 1〜2 を推奨。プールはプロセスのグローバルに 1 つだけ持ち、リクエストごとに作らない。Vercel Fluid Compute のように 1 インスタンスが複数リクエストを処理する環境ではプールの共有が有効、とも公式に記載がある。
* 関数の凍結中はアイドル接続を閉じるタイマーが止まる(公式の「container suspension」の記述)ため、`SetConnMaxIdleTime(30s)`・`SetConnMaxLifetime(5m)` と短くする。
* PgBouncer の transaction mode ではセッション状態(`SET`、一時テーブル、SQL レベルの `PREPARE`)が使えない。pgx の既定は名前付き prepared statement のキャッシュだが、プーラーのバージョン依存を避けるため `QueryExecModeCacheDescribe`(名前付き statement を使わない)にしている。
* **TLS 必須**: ローカル以外のホストでは `sslmode=require` 以上でない接続文字列を `Open` が拒否する(平文フォールバックも拒否)。Neon 公式の接続文字列は `sslmode=require&channel_binding=require`。接続文字列の解析エラーには元の文字列(パスワード)を含めない。
* 環境変数: `DATABASE_URL`(pooled、アプリ)、`DATABASE_URL_UNPOOLED`(direct、マイグレーション)。`.env.example` に雛形のみ記載し、実値は `.env.local` / Vercel の環境変数。Vercel Marketplace の Neon 連携がこれらの名前の変数を自動設定するかは**未確認**(要確認。異なれば名前をマッピングする)。

### マイグレーション

* ツールは **sql-migrate**(`github.com/rubenv/sql-migrate`、オーナー決定)。
  * Go のライブラリとして使え、SQL ファイル(`-- +migrate Up` / `-- +migrate Down`)を `embed` してバイナリ/テストに同梱できる(CLI のインストール不要。`go run ./cmd/migrate`)。
  * 適用済みの記録は `gorp_migrations` テーブルに残る。
  * 注意: goose の Provider と違い、sql-migrate が複数プロセスの同時実行を排他する仕組みは確認できていない。Production ビルドは通常 1 本ずつなので、単一実行を前提とする。
  * Atlas は宣言的で強力だが、外部 CLI/サービスへの依存が増え、個人利用の規模には過剰。GORM の `AutoMigrate` は変更履歴・ロールバックが残らないため不採用。
* マイグレーションは **direct 接続**で実行する(DDL を使うため。公式もマイグレーションには direct を推奨)。
* 適用は **Vercel のビルド時**(Production / Preview 共通)に `scripts/vercel-build.sh` が `go run ./cmd/migrate` を実行して行う(オーナー決定)。接続先は Vercel の環境変数 `DATABASE_URL_UNPOOLED`(Neon 連携が設定済み)。ローカルからは `pnpm db:migrate`。
  * 失敗するとビルドが止まるため、スキーマが古いままコードがデプロイされるのを防げる。
  * Preview は Neon の **Preview ブランチ**(`preview/<git ブランチ名>`、デフォルトの `main` から作成)に分離されている。Vercel の Neon 連携の「Create database branch for deployment」で Preview が有効で、ブランチ固有の接続情報はデプロイ時に注入される(Vercel の環境変数画面には表示されない)。そのため Preview ビルドのマイグレーションは Production(`main` ブランチ)に影響しない。2026-12-04 に Neon コンソールで `preview/feat/db-neon` へのテーブル作成と、`main` の `public` が空であることを確認した。
  * Preview ブランチは `main` から作られるため、Preview ビルドでは `main` のスキーマを起点に毎回マイグレーションが適用される。Production への初回適用は、main での最初の Production ビルドで行われる。
  * Preview ブランチは Vercel のデプロイが削除されるまで残る(既定の保持期間は 6 か月)。無料枠の容量・コンピュート上限に注意し、不要なブランチは掃除する。
  * 留意: ビルドが migrate の後で失敗すると DB だけ先に進む。マイグレーションは後方互換(列追加→切替→削除の段階分け)で書く。ビルドが同時に走ると sql-migrate は排他しないため競合しうる(個人利用では稀と見ている)。
* ローカル開発は docker の Postgres、または Neon の開発用ブランチ(README 参照)。CI は GitHub Actions の service container。

### 未解決(推測で確定しない)

* Vercel Functions 上の Go Route Handler から実際に Neon へ接続できるか(ADR-0010 の Confirmation、Go Route Handlers の Vercel 動作が前提)。
* Vercel Marketplace 連携が設定する環境変数名。
* マイグレーションの自動化の要否。
* Neon の無料枠・料金・プラン(スケールゼロからの起動遅延を含む)。

### Consequences

* Good, because 接続数が「インスタンス数 × 2」に抑えられ、Neon の pooler で多重化される
* Good, because TLS 無しの設定ミスを起動時に検出できる
* Good, because マイグレーションが SQL ファイルとして履歴に残り、テストで up/down/up を検証できる
* Bad, because 名前付き prepared statement を使わないため、同一クエリの再 Parse コストがある(小規模では無視できる見込み)
* Bad, because ビルド時に自動適用されるため、後方互換でないマイグレーションは、ビルド失敗時などに旧コードを壊しうる。sql-migrate は同時実行の排他を提供しない
* Bad, because GORM は抽象化が厚く、`json.RawMessage`(jsonb)や `INSERT ... SELECT`・`DISTINCT ON` などは生 SQL(`Raw`)で書いている

### Confirmation

* `internal/db`・`internal/store` のテスト(マイグレーション up/down/up、リポジトリの CRUD・CASCADE・制約)が CI の Postgres service container で通ること。
* Neon の実インスタンスへの接続確認は、オーナーが Neon プロジェクトを用意した後に実施し、結果を本 ADR に追記する。

## More Information

* 関連: [ADR-0010](0010-infrastructure-vercel-marketplace-db-r2.md)、[ADR-0012](0012-personal-data-retention-and-snapshot.md)
* 出典(2026-12-04 確認): [Neon: Connection pooling](https://neon.com/docs/connect/connection-pooling)、[Neon: Serverless connection pooling](https://neon.com/docs/guides/serverless-connection-pooling)
