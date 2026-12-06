# 開発ガイド

README から分離した、開発者向けの実装メモ・手元での確認手順。クイックスタートは [README](../README.md)、本番デプロイは [deploy.md](deploy.md)、API は [api/README.md](api/README.md) を参照。

## ログイン(Google)

本人だけが使えるよう、Auth.js(next-auth v5 beta)の Google ログイン + 許可メールアドレス 1 件で保護している([ADR-0013](adr/0013-google-login-single-owner.md))。

- `.env.local` に `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` / `AUTH_SECRET`(`openssl rand -base64 32`)/ `ALLOWED_EMAIL` を設定する
- Google Cloud の OAuth クライアントの承認済みリダイレクト URI に `http://localhost:3000/api/auth/callback/google` を登録する

## Go Route Handler

- Go Route Handler は `app/**/route.go`(`package route`、`GET`/`POST` 等の関数)。experimental のため `next.config.ts` の `experimental.goRoutes` を有効化している([ADR-0002](adr/0002-nextjs-with-go-route-handlers.md))
- **API は 1 つのキャッチオール `app/api/[[...path]]/route.go` にまとめる**(Vercel Hobby は 1 デプロイ 12 Functions まで。ルートごとに分けると超える)。振り分けは `internal/api/routes.go` のルート表で行い、エンドポイントを足すときはルート表に 1 行足す(`route.go` は触らない)
- 静的な `app/api/live`(WebSocket プロキシ)・`app/api/auth` は Next.js の優先順位でキャッチオールより先に選ばれる
- `go test ./...` は使えない(`app/api/[[...path]]` の名前に `...` があるため)。`pnpm test:go` は `./internal/... ./cmd/...` を対象にする
- Vercel では `vercel.json` の `buildCommand`(`scripts/vercel-build.sh`)が Go を取得して PATH に通してから `next build` する(ビルドイメージに Go が無いため)

## データベース(Neon Postgres)

接続・マイグレーション方針は [ADR-0011](adr/0011-neon-connection-and-migrations.md)。ORM は GORM、マイグレーションは sql-migrate。スキーマは `internal/db/migrations/`(`-- +migrate Up/Down`)、リポジトリ層は `internal/store`。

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
3. マイグレーションは、Vercel のビルド時(Production / Preview 共通)に `scripts/vercel-build.sh` が自動で適用する(失敗するとビルドが止まる)。Preview は Neon の Preview ブランチ(`preview/<git ブランチ名>`、`main` から作成)に分離され、Production は `main` ブランチを使う(Vercel の Neon 連携の「Create database branch for deployment」)。ローカルから適用する場合は `pnpm db:migrate`。

## プライバシー・ログ・利用量

- **ログ**: アプリログは構造化(JSON)で、`internal/logging` が個人情報・文字起こし本文・プロンプト・トークンなどを出さない(属性名の遮断 + メールアドレス・電話番号・API キー・認証情報入り URL の伏せ字)。1 リクエスト 1 行(メソッド・パス・ステータス・所要時間)のみ。レベルは `LOG_LEVEL`。
- **利用量(NF-8)**: `GET /api/usage?month=YYYY-MM`(JST)でセッションごとの時間と月間合計を返す。1 セッションの最大時間 `SESSION_MAX_MINUTES`・月間上限 `MONTHLY_LIMIT_MINUTES` はは未設定なら上限なし。推奨値(30 分 / 300 分 / 警告比率 0.8)は Vercel に設定する([deploy.md §3.6](deploy.md))。S-8 の「今月の利用時間」に表示され、超過は警告のみ。方針は [ADR-0015](adr/0015-gemini-paid-tier-and-usage-limits.md)。
- **Paid tier**: 個人情報を送るため、請求先設定済み(Paid tier)の GCP プロジェクトの Vertex AI を使う運用を提案している(ADR-0015、オーナー確認前)。Gemini の認証は API キーではなく OIDC(Workload Identity Federation。[deploy.md §3.4](deploy.md)、[wif-setup.md](wif-setup.md))。
- **全データ削除**: 設定・プライバシー(S-8)から実行できる。DB の行はすべて消え、R2 の録音オブジェクトもサーバーが削除する(失敗時は警告ログに件数が残り、ライフサイクルルールが消す)。Neon のバックアップ(履歴ウィンドウ)は対象外([仕様 §7](requirements/03-specification.md)、deploy.md §3.7)。
- **保存期間と自動削除**: セッション(文字起こし・評価・スナップショット)は既定 180 日(`RETENTION_DAYS`)で、Vercel Cron が毎日 `GET /api/internal/cleanup`(`CRON_SECRET` で認証)を呼んで削除する。Production のみ実行。設定手順は [deploy.md §3.7](deploy.md)、方針は [ADR-0012](adr/0012-personal-data-retention-and-snapshot.md)。
- **録音(任意)**: 設定でオンにした練習は、ブラウザが録音して署名付き URL で R2 へ直接アップロードする(`lib/recording.ts`、`internal/api/recording.go`)。R2 が未設定なら録音は使えない(練習には影響しない)。R2 の設定・CORS・ライフサイクルルールは [deploy.md §5](deploy.md)。
- **個人情報列の暗号化(任意)**: `DATA_ENCRYPTION_KEY` を設定すると、プロフィール・文字起こし本文・スナップショットを AES-256-GCM で暗号化して保存する(`internal/store/crypt.go`。未設定なら平文)。既存データの移行・鍵の更新は `go run ./cmd/reencrypt`(手順・鍵のバックアップは [deploy.md §3.8](deploy.md)、方針は ADR-0012)。

### 手元での確認(Vertex AI の認証が必要な部分)

1. `vercel env pull` で `VERCEL_OIDC_TOKEN` を取得し、`.env.local` に `GCP_*`・`LIVE_TICKET_SECRET` と `SESSION_MAX_MINUTES=1` を設定して `pnpm dev`
2. ログイン後に練習を開始し、1 分以上たったときの挙動を確かめて結果を ADR-0015 に追記する(接続チケットの期限は再接続を拒むだけで、確立済みの接続を切るかは未実装)
3. `curl -b <ログインのクッキー> localhost:3000/api/usage` で利用時間が増えること、ターミナルのログに本文・メールアドレスが出ていないことも確認する

## 練習画面(S-5)の音声対話クライアント

ブラウザが Live プロキシ(`/api/live`)経由で Live API とつなぐ([ADR-0005](adr/0005-live-api-connection-and-auth.md))。実装は `lib/live/`、AudioWorklet は `public/audio/`。

| ファイル | 役割 |
|---|---|
| `lib/live/protocol.ts` | メッセージの組み立て・解析(setup / 音声 / 文字起こし / goAway / 再開ハンドル) |
| `lib/live/live-session.ts` | 接続・再接続(sessionResumption のハンドル、GoAway での切り替え、切断時のバックオフ再試行)・割り込み・ミュート |
| `lib/live/browser-audio.ts` + `public/audio/*.js` | マイク(AudioWorklet で PCM 16kHz)と再生(AudioWorklet で PCM 24kHz) |
| `lib/practice-phase.ts` | 画面の状態(準備中 → 接続中 → 面接中 ⇄ 再接続中 → 終了処理中 → 完了 / エラー) |
| `components/features/practice/transcript-panel.tsx` | 文字起こしを assistant-ui(外部ストア・ランタイム)で表示 |

ブラウザは `/api/live?ticket=…[&resume=…]` に接続し、setup は送らない(プロキシがサーバー内で送る)。

### Google Cloud の認証なしでの検証

Live プロキシと Live API を再現したテスト用サーバー(`mocks/live-server.ts`)がある。

```bash
pnpm mock:live                       # ws://127.0.0.1:8787 で起動
# 別ターミナル: API は MSW のモック、Live はこのサーバーへ
NEXT_PUBLIC_API_MOCKING=enabled NEXT_PUBLIC_LIVE_ENDPOINT=ws://127.0.0.1:8787 pnpm dev
# 次に始まるセッションで GoAway / 切断を起こす: curl "http://127.0.0.1:8787/__scenario?name=goaway"(drop / dropall も可)
```

- `NEXT_PUBLIC_LIVE_ENDPOINT` が無く `NEXT_PUBLIC_API_MOCKING=enabled` のときは、台本どおりに話す面接官(`mocks/live.ts`)になる
- `pnpm test` には、実際の `LiveSession` をこのサーバーに WebSocket でつなぐテスト(接続・文字起こし・GoAway・切断・再試行・認証エラー)が含まれる

### 実 API での確認(オーナー向け)

最新の Chrome で `pnpm dev` → ログイン → プロフィール入力 → S-3 で「この面接官で練習を始める」。

1. マイク許可後、面接官が日本語で話し始める(応答音声が再生され、文字起こしが右に出る)
2. 話しかけると自分の発話が文字起こしされ、面接官の話の途中で話し始めると面接官が止まる(割り込み)。「発話を遮る」ボタンでも止まる
3. 10 分を超えても会話が続く(「再接続中」を挟んで「面接中」に戻る)。切れたままなら「再接続する」を試す
4. 「面接を終了」で文字起こしが保存され、振り返り(S-6)へ移る

## 文書の読み方

1. 要求(なぜ作るか)→ 2. 要件(何を満たすか、優先度)→ 3. 仕様(どう振る舞うか)の順に具体化される。
2. 技術選定の理由は ADR に分離している。ステータスは [adr/README.md](adr/README.md) を参照。
3. 推測で埋めずに「**要確認**」「**未解決事項**」として残している箇所がある。決定したら該当文書と ADR を更新する。

## 出典・前提とした外部情報(2026-12-03 時点で確認)

- Next.js 16.5 リリースブログ: <https://nextjs.org/blog/next-16-5>
- Gemini Live API 概要・WebSocket・セッション管理: <https://ai.google.dev/gemini-api/docs/live-api>
- 製品としての Gemini Live(API ではなく製品概要): <https://gemini.google/overview/gemini-live/>

外部仕様(特にモデル名・制限・料金)は変わりやすいため、実装前に再確認すること。
