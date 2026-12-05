# interview-gemini-live

Gemini Live API を使った、AI 相手の**面接練習アプリ**。自分自身が使う個人用(主に転職面接、日本語のみ)。

> ステータス: **初期実装中**(プロジェクト雛形まで)。docs の内容はレビュー前の初版で、未確定事項は各文書の「未解決事項」に質問形で残しています。

## 何を解決するか

面接を練習したいが、一人では練習できない、またはやり方が分からない。
本アプリは、AI 面接官と**音声でリアルタイムに**対話し、**自分の経歴・志望先を踏まえた**練習ができ、**面接官のタイプ・質問観点・評価基準を「スキル」として差し替え**られることを目指す。

## 技術構成(案)

| 領域 | 採用(案) | 備考 |
|---|---|---|
| フレームワーク | Next.js 16.5 | Go Route Handlers は**実験的機能**([ADR-0002](docs/adr/0002-nextjs-with-go-route-handlers.md)) |
| Route Handler | Go(`route.go`) | Go 1.27.4(Next.js の要件は 1.24 以上)、Turbopack 前提 |
| リアルタイム音声 | Gemini Live API | [ADR-0003](docs/adr/0003-gemini-live-api.md)、接続・認証方式は [ADR-0005](docs/adr/0005-live-api-connection-and-auth.md)(proposed) |
| チャット UI | assistant-ui | [ADR-0004](docs/adr/0004-assistant-ui-for-chat-ui.md) |
| スタイル | Tailwind CSS | デザインは [docs/design](docs/design/README.md) |
| インフラ | Vercel + Neon(Postgres、Vercel Marketplace)+ Cloudflare R2 | [ADR-0010](docs/adr/0010-infrastructure-vercel-marketplace-db-r2.md)(ADR-0007 を置き換え)。全体図は [仕様 §1](docs/requirements/03-specification.md) |
| モデル | Live 対応モデル(要確認)+ gemini-4-neon(評価生成案) | `gemini-4-neon` は Live API 非対応と公式に記載。[ADR-0008](docs/adr/0008-model-selection.md)(proposed) |

## 開発手順

前提: Node.js 20.9 以上、pnpm、**Go 1.27.4**(Next.js 16.5 の最低要件は 1.24。プロジェクトは `go.mod` で 1.27.4 に固定)(`route.go` のコンパイルに必要。無いと `next dev` / `next build` が Go ルートを処理できない)。

```bash
pnpm install
cp .env.example .env.local   # 値を設定(秘密情報はコミットしない)
pnpm dev                     # http://localhost:3000 (Turbopack)。GET /api/health が Go で動作
```

### ログイン(Google)

本人だけが使えるよう、Auth.js(next-auth v5 beta)の Google ログイン + 許可メールアドレス 1 件で保護している([ADR-0013](docs/adr/0013-google-login-single-owner.md))。`.env.local` に `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` / `AUTH_SECRET`(`openssl rand -base64 32`)/ `ALLOWED_EMAIL` を設定し、Google Cloud の OAuth クライアントの承認済みリダイレクト URI に `http://localhost:3000/api/auth/callback/google` を登録する。

| コマンド | 内容 |
|---|---|
| `pnpm lint` / `pnpm format` | oxlint + oxfmt による lint / format(Markdown は対象外) |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest |
| `pnpm test:go` | Go のテスト(`go test ./internal/... ./cmd/...`。`app/api/[[...path]]` の名前に `...` があり `./...` は使えない) |
| `pnpm build` | 本番ビルド(Go ルートのコンパイルを含む) |

## プライバシー・ログ・利用量

- **ログ**: アプリログは構造化(JSON)で、`internal/logging` が個人情報・文字起こし本文・プロンプト・トークンなどを出さない(属性名の遮断 + メールアドレス・電話番号・API キー・認証情報入り URL の伏せ字)。1 リクエスト 1 行(メソッド・パス・ステータス・所要時間)のみ。レベルは `LOG_LEVEL`。
- **利用量(NF-8)**: `GET /api/usage?month=YYYY-MM`(JST)でセッションごとの時間と月間合計を返す。1 セッションの最大時間 `SESSION_MAX_MINUTES`・月間上限 `MONTHLY_LIMIT_MINUTES` は**値が未決定のため既定は未設定**(上限なし)。方針は [ADR-0015](docs/adr/0015-gemini-paid-tier-and-usage-limits.md)(proposed)。
- **Paid tier**: 個人情報を送るため、請求先設定済み(Paid tier)の GCP プロジェクトの Vertex AI を使う運用を提案している(ADR-0015、オーナー確認前)。Gemini の認証は API キーではなく OIDC(Workload Identity Federation。[docs/deploy.md §3.4](docs/deploy.md))。
- **全データ削除**: 設定・プライバシー(S-8)から実行できる。DB の行はすべて消えるが、R2 の録音オブジェクトと Neon のバックアップは対象外([仕様 §7](docs/requirements/03-specification.md))。
- **手元での確認(Vertex AI の認証が必要な部分)**: `vercel env pull` で `VERCEL_OIDC_TOKEN` を取得し、`.env.local` に `GCP_*`・`LIVE_TICKET_SECRET` と `SESSION_MAX_MINUTES=1` を設定して `pnpm dev`、ログイン後に練習を開始して 1 分以上たったときの挙動(接続チケットの期限は再接続を拒むだけで、確立済みの接続を切るかは未実装)を確かめ、結果を ADR-0015 に追記する(未検証)。`curl -b <ログインのクッキー> localhost:3000/api/usage` で利用時間が増えること、ターミナルのログに本文・メールアドレスが出ていないことも確認できる。

## データベース(Neon Postgres)

接続・マイグレーション方針は [ADR-0011](docs/adr/0011-neon-connection-and-migrations.md)(proposed)。ORM は GORM、マイグレーションは sql-migrate。スキーマは `internal/db/migrations/`(`-- +migrate Up/Down`)、リポジトリ層は `internal/store`。

### ローカル(docker)

```bash
docker compose up -d db
export DATABASE_URL_UNPOOLED=postgres://postgres:postgres@localhost:5432/interview?sslmode=disable
pnpm db:migrate                       # マイグレーション適用(冪等)
export TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/interview?sslmode=disable
pnpm test:go                          # TEST_DATABASE_URL 未設定の DB テストはスキップされる
```

DB テストはテストごとに専用スキーマを作って後始末するため、開発用 DB と同居できる。

### Neon

1. Vercel Marketplace(または Neon コンソール)で Neon プロジェクトを作成する。開発用には Neon の**ブランチ**を作り、本番と分ける。
2. コンソールの Connect で **pooled**(ホスト名に `-pooler`)の接続文字列を `DATABASE_URL` に、**direct**(`-pooler` なし)を `DATABASE_URL_UNPOOLED` に設定する(`.env.local` または Vercel の環境変数。コミットしない)。
3. マイグレーションは、Vercel のビルド時(Production / Preview 共通)に `scripts/vercel-build.sh` が自動で適用する(Vercel の環境変数 `DATABASE_URL_UNPOOLED` を使用)。失敗するとビルドが止まる。Preview は Neon の Preview ブランチ(`preview/<git ブランチ名>`、`main` から作成)に分離され、Production は `main` ブランチを使う(Vercel の Neon 連携の「Create database branch for deployment」)。ローカルから適用する場合は `pnpm db:migrate`。

Go Route Handler は `app/**/route.go`(`package route`、`GET`/`POST` 等の関数)。**API は 1 つのキャッチオール `app/api/[[...path]]/route.go` にまとめ**(Vercel の Hobby プランは 1 デプロイ 12 Functions まで。ルートごとに分けると超える)、振り分けは `internal/api/routes.go` のルート表で行う。エンドポイントを足すときはルート表に 1 行足す(`route.go` は触らない)。静的な `app/api/live`(WebSocket プロキシ)・`app/api/auth` は Next.js の優先順位でキャッチオールより先に選ばれる。experimental のため `next.config.ts` の `experimental.goRoutes` を有効化している([ADR-0002](docs/adr/0002-nextjs-with-go-route-handlers.md))。CI は `.github/workflows/ci.yml`。

## デプロイ

Vercel(Production は `main`、PR は Preview)にデプロイする。環境変数の一覧、Vercel / Neon / Google OAuth / R2 の設定手順(オーナー作業)、デプロイ後の確認は [docs/deploy.md](docs/deploy.md)。R2 は録音を採用する場合のみ必要で、署名付き URL の下地(`internal/external/r2`)だけを用意してある。

## 練習画面(S-5)の音声対話クライアント

ブラウザが Live API(WebSocket)へ直接つなぐ(ADR-0005 案 A)。実装は `lib/live/`、AudioWorklet は `public/audio/`。

| ファイル | 役割 |
|---|---|
| `lib/live/protocol.ts` | メッセージの組み立て・解析(setup / 音声 / 文字起こし / goAway / 再開ハンドル) |
| `lib/live/live-session.ts` | 接続・再接続(sessionResumption のハンドル、GoAway での切り替え、切断時のバックオフ再試行)・割り込み・ミュート |
| `lib/live/browser-audio.ts` + `public/audio/*.js` | マイク(AudioWorklet で PCM 16kHz)と再生(AudioWorklet で PCM 24kHz) |
| `lib/practice-phase.ts` | 画面の状態(準備中 → 接続中 → 面接中 ⇄ 再接続中 → 終了処理中 → 完了 / エラー) |
| `components/features/practice/transcript-panel.tsx` | 文字起こしを assistant-ui(外部ストア・ランタイム)で表示 |

**Google Cloud の認証なしでの検証**: Live プロキシと Live API を再現したテスト用サーバー(`mocks/live-server.ts`)がある。

```bash
pnpm mock:live                       # ws://127.0.0.1:8787 で起動
# 別ターミナル: API は MSW のモック、Live はこのサーバーへ
NEXT_PUBLIC_API_MOCKING=enabled NEXT_PUBLIC_LIVE_ENDPOINT=ws://127.0.0.1:8787 pnpm dev
# 次に始まるセッションで GoAway / 切断を起こす: curl "http://127.0.0.1:8787/__scenario?name=goaway"(drop / dropall も可)
```

`NEXT_PUBLIC_LIVE_ENDPOINT` が無く `NEXT_PUBLIC_API_MOCKING=enabled` のときは、従来どおり台本どおりに話す面接官(`mocks/live.ts`)になる。`pnpm test` には、実際の `LiveSession` をこのサーバーに WebSocket でつなぐテスト(接続・文字起こし・GoAway・切断・再試行・認証エラー)。ブラウザは `/api/live?ticket=…[&resume=…]` に接続し、setup は送らない(プロキシがサーバー内で送る。ADR-0005)が含まれる。

**実 API での確認(オーナー向け)**: 上の「Gemini Live API を試す」の準備のうえ、最新の Chrome で `pnpm dev` → ログイン → プロフィール入力 → S-3 で「この面接官で練習を始める」。次を見てほしい(いずれも**未検証**)。

1. マイク許可後、面接官が日本語で話し始める(応答音声が再生され、文字起こしが右に出る)。
2. 話しかけると自分の発話が文字起こしされ、面接官の話の途中で話し始めると面接官が止まる(割り込み)。「発話を遮る」ボタンでも止まる。
3. 10 分を超えても会話が続く(「再接続中」を挟んで「面接中」に戻る)。切れたままなら「再接続する」を試す。
4. 「面接を終了」で文字起こしが保存され、振り返り(S-6)へ移る。

## ドキュメント

| 文書 | 内容 |
|---|---|
| [docs/requirements/01-problem-and-needs.md](docs/requirements/01-problem-and-needs.md) | 課題・ペルソナ・要求 |
| [docs/requirements/02-requirements.md](docs/requirements/02-requirements.md) | 機能要件・非機能要件・優先度 |
| [docs/requirements/03-specification.md](docs/requirements/03-specification.md) | 画面・セッションの流れ・データ・API 境界・スキル機構・プライバシー・音声保存方針 |
| [docs/deploy.md](docs/deploy.md) | デプロイ手順(Vercel / Neon / R2)・環境変数一覧・CI/CD |
| [docs/api/README.md](docs/api/README.md) | API 仕様(OpenAPI は [openapi.yaml](docs/api/openapi.yaml)、モックは `mocks/`) |
| [docs/design/README.md](docs/design/README.md) | デザイン方針(TaviNikkiy Design System をベースに配色のみ変更) |
| [docs/design/color-tokens.md](docs/design/color-tokens.md) | 新カラートークン(light / dark)とコントラスト |
| [docs/adr/README.md](docs/adr/README.md) | ADR 一覧と追加手順(MADR 4.0) |

## 文書の読み方

1. 要求(なぜ作るか)→ 2. 要件(何を満たすか、優先度)→ 3. 仕様(どう振る舞うか)の順に具体化されます。
2. 技術選定の理由は ADR に分離しています。ステータスが `proposed` のものはオーナー未確認です。
3. 推測で埋めずに「**要確認**」「**未解決事項**」として残している箇所があります。決定したら該当文書と ADR を更新してください。

## 出典・前提とした外部情報(2026-12-03 時点で確認)

- Next.js 16.5 リリースブログ: <https://nextjs.org/blog/next-16-5>
- Gemini Live API 概要・WebSocket・セッション管理: <https://ai.google.dev/gemini-api/docs/live-api>
- 製品としての Gemini Live(API ではなく製品概要): <https://gemini.google/overview/gemini-live/>

外部仕様(特にモデル名・制限・料金)は変わりやすいため、実装前に再確認すること。

Vercel では `vercel.json` の `buildCommand`(`scripts/vercel-build.sh`)が Go を取得して PATH に通してから `next build` する(ビルドイメージに Go が無いため)。
