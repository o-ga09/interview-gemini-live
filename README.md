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
| モデル | 音声対話: `gemini-4-live`(環境変数 `GEMINI_LIVE_MODEL`)、評価生成: `gemini-4-neon`(`GEMINI_EVAL_MODEL`) | `gemini-4-neon` は Live API 非対応(公式)のため評価生成にだけ使う。2026-12-05 に公式 docs で再確認。[ADR-0008](docs/adr/0008-model-selection.md)(proposed) |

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
| `pnpm test:go` | Go のテスト(`go test ./...`) |
| `pnpm build` | 本番ビルド(Go ルートのコンパイルを含む) |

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

Go Route Handler は `app/**/route.go`(`package route`、`GET`/`POST` 等の関数)。experimental のため `next.config.ts` の `experimental.goRoutes` を有効化している([ADR-0002](docs/adr/0002-nextjs-with-go-route-handlers.md))。CI は `.github/workflows/ci.yml`。

## Gemini Live API を試す(エフェメラルトークン発行)

長期 API キーはサーバー(Go Route Handler)だけが持ち、ブラウザには `uses: 1` の短命トークンだけを渡す([ADR-0005](docs/adr/0005-live-api-connection-and-auth.md))。手元で実接続を試す手順:

1. [Google AI Studio](https://aistudio.google.com/) で API キーを作る(**Paid tier(請求先設定済み)推奨**。Free tier は入力が製品改善に使われる。仕様 §7)。
2. `.env.local` に `GEMINI_API_KEY=...` を設定する。モデルは既定で十分(変えるときだけ `GEMINI_LIVE_MODEL` / `GEMINI_EVAL_MODEL`。Live には **Live API 対応モデル**を指定すること)。
3. DB を用意して(上の「データベース」)`pnpm dev`、ログインしてプロフィールを入力し、`POST /api/sessions` を呼ぶ(S-3 の「この面接官で練習を始める」からも呼ばれる)。
   ```bash
   # ログイン済みブラウザの DevTools の Console から(Cookie が必要なため curl ではなくこちら)
   await (await fetch("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ skillId: "<GET /api/skills で得た id>" }) })).json()
   // => { sessionId, token: "auth_tokens/...", model: "gemini-4-live", expiresAt }
   ```
4. 失敗したら 502(`トークンの発行に失敗しました`)。サーバーログ(`internal error` ではなく `upstream_error` の応答)で HTTP ステータスだけ分かる(応答本文・キー・プロンプトはログに出さない)。キー未設定・モデル名の誤り・Paid tier でない、が主な原因。

## 練習画面(S-5)の音声対話クライアント

ブラウザが Live API(WebSocket)へ直接つなぐ(ADR-0005 案 A)。実装は `lib/live/`、AudioWorklet は `public/audio/`。

| ファイル | 役割 |
|---|---|
| `lib/live/protocol.ts` | メッセージの組み立て・解析(setup / 音声 / 文字起こし / goAway / 再開ハンドル) |
| `lib/live/live-session.ts` | 接続・再接続(sessionResumption のハンドル、GoAway での切り替え、切断時のバックオフ再試行)・割り込み・ミュート |
| `lib/live/browser-audio.ts` + `public/audio/*.js` | マイク(AudioWorklet で PCM 16kHz)と再生(AudioWorklet で PCM 24kHz) |
| `lib/practice-phase.ts` | 画面の状態(準備中 → 接続中 → 面接中 ⇄ 再接続中 → 終了処理中 → 完了 / エラー) |
| `components/features/practice/transcript-panel.tsx` | 文字起こしを assistant-ui(外部ストア・ランタイム)で表示 |

**実 API キー無しでの検証**: Live API を再現したテスト用サーバー(`mocks/live-server.ts`)がある。

```bash
pnpm mock:live                       # ws://127.0.0.1:8787 で起動
# 別ターミナル: API は MSW のモック、Live はこのサーバーへ
NEXT_PUBLIC_API_MOCKING=enabled NEXT_PUBLIC_LIVE_ENDPOINT=ws://127.0.0.1:8787 pnpm dev
# 次に始まるセッションで GoAway / 切断を起こす: curl "http://127.0.0.1:8787/__scenario?name=goaway"(drop / dropall も可)
```

`NEXT_PUBLIC_LIVE_ENDPOINT` が無く `NEXT_PUBLIC_API_MOCKING=enabled` のときは、従来どおり台本どおりに話す面接官(`mocks/live.ts`)になる。`pnpm test` には、実際の `LiveSession` をこのサーバーに WebSocket でつなぐテスト(接続・文字起こし・GoAway・切断・再試行・認証エラー)が含まれる。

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
- Gemini Live API 概要・WebSocket・エフェメラルトークン・セッション管理: <https://ai.google.dev/gemini-api/docs/live-api>
- 製品としての Gemini Live(API ではなく製品概要): <https://gemini.google/overview/gemini-live/>

外部仕様(特にモデル名・制限・料金)は変わりやすいため、実装前に再確認すること。

Vercel では `vercel.json` の `buildCommand`(`scripts/vercel-build.sh`)が Go を取得して PATH に通してから `next build` する(ビルドイメージに Go が無いため)。
