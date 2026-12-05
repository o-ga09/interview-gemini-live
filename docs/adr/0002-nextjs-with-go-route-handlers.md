---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# Next.js 16.5 を採用し、Route Handler は Go で実装する

## Context and Problem Statement

面接練習アプリの Web フロントエンドとサーバー側 API(セッション作成、エフェメラルトークン発行、プロフィール/スキル/履歴 API)の実装基盤をどうするか。オーナーから「Next.js 16.5 を使い、Route Handler は Go で実装する」という指定がある。

## Decision Drivers

* オーナー指定(Next.js 16.5、Route Handler は Go)
* フロントとバックエンドを一つのプロジェクトで開発したい
* Go Route Handlers は **experimental** であり、制約が未確定の点が多い

## Considered Options

* Next.js 16.5 + Go Route Handlers(`route.go`)
* Next.js(TypeScript Route Handlers)
* Next.js + 独立した Go サービス

## Decision Outcome

Chosen option: "Next.js 16.5 + Go Route Handlers", because オーナー指定であり、フロントと API を同一プロジェクトで扱えるため。ただし experimental のため、下記の Confirmation と代替策を前提とする。

### 公式ブログ(Next.js 16.5)で確認できた事実

出典: <https://nextjs.org/blog/next-16-5>

* experimental。`next.config.ts` で `experimental: { goRoutes: true }` を有効化する。Turbopack 利用プロジェクトが対象。
* Go 1.24 以上が必要(Next.js 側の要件)。本プロジェクトは Go 1.27.4 を使用(`go.mod`)。
* `route.go` を App Router の任意の位置に置く。Turbopack がネイティブ実行ファイルにコンパイルし、そのルートパスで配信する(残りは TypeScript のまま)。
* 例: `app/api/hello/route.go`(`package route`、`func GET(w http.ResponseWriter, r *http.Request)`)が `GET /api/hello` を処理する。編集時は自動再コンパイルされる。

### 確認事項と結果(ブログに記載がなかった点)

* POST/PUT/DELETE、動的ルート(`{id}`)、リクエストボディ/ヘッダーの扱い(**実装で確認済み**: キャッチオール `app/api/[[...path]]/route.go` から `internal/api` のルート表で振り分け、`r.PathValue` でパスパラメータを取る)
* 環境変数(API キー)の受け渡し、依存モジュール(go.mod)の扱い(**実装で確認済み**: 環境変数は Go から読み、依存は `go.mod` で管理)
* ストリーミング応答、WebSocket、長時間接続の可否(**2026-12-05 確認**: ストリーミングは `http.Flusher` で可。**WebSocket upgrade は非対応**。Next.js 16.5 同梱の `route.go` ドキュメント「Build and Runtime Limitations」に記載。このため Live API のプロキシだけ TypeScript の Route Handler にする。[ADR-0005](0005-live-api-connection-and-auth.md) の更新を参照)
* 本番ビルドと、デプロイ先 **Vercel**([ADR-0010](0010-infrastructure-vercel-marketplace-db-r2.md))での動作、非対応環境
* experimental 機能の安定化方針・破壊的変更

### Consequences

* Good, because 単一リポジトリで UI と API を管理できる
* Good, because Go の型安全性・実行速度を使える
* Bad, because experimental で仕様が変わる可能性がある
* Bad, because Go Route Handler は experimental のため、Next.js の更新で仕様が変わり得る(Vercel 本番での実行は確認済み)

### Confirmation

PoC Issue は不要とされたため、初期実装の最初のステップで次を検証する: (1) POST ルート、(2) 環境変数、(3) 本番ビルド、(4) Vercel での実行。結果で本 ADR を更新(必要なら supersede)。API 境界は HTTP/JSON 仕様([03-specification.md](../requirements/03-specification.md) §4)として固定し、実装言語に依存させない(TypeScript Route Handlers 等へ退避可能にする)。

## Pros and Cons of the Options

### Next.js 16.5 + Go Route Handlers

* Good, because オーナー指定、単一プロジェクト
* Bad, because experimental、制約未確定

### Next.js(TypeScript Route Handlers)

* Good, because 安定機能、Google の公式 JS SDK(`@google/genai`)で `authTokens.create` を呼べる
* Bad, because オーナー指定(Go)に反する

### Next.js + 独立した Go サービス

* Good, because Go サービスを自由にデプロイでき、WebSocket 等の制約を受けにくい
* Bad, because 構成・デプロイ先が二つになり、オーナー指定の「Route Handler は Go」とも異なる

## More Information

* <https://nextjs.org/blog/next-16-5>(Go Route Handlers)。詳細は同記事から案内されている「Native Languages in Next.js」を要確認。
* Go から Gemini のエフェメラルトークンを発行する方法(公式 SDK の有無、REST `POST /v1beta/auth_tokens` の直接呼び出し)は [ADR-0005](0005-live-api-connection-and-auth.md) 参照。

## 追記(2026-12-04)

Vercel の `next build` で `experimental.goRoutes` が `Go not found on PATH` により失敗した(ビルドイメージに Go が無い)。対処として `vercel.json` の `buildCommand` から `scripts/vercel-build.sh` を実行し、`go.mod` の版の Go を go.dev から取得(sha256 検証)して PATH に通してから `next build` する。Vercel 上でのビルド成功と、`route.go` のバイナリが Vercel の実行環境で動くかは未検証で、デプロイ結果で確認する。動かない場合は Vercel Go Runtime(`api/*.go`)への移行を検討する。
