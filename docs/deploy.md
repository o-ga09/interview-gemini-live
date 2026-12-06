# デプロイ手順と環境変数

Vercel(Next.js + Go Route Handlers)+ Neon(Postgres、Vercel Marketplace)+ Cloudflare R2(録音を採用する場合のみ)の構成([ADR-0010](adr/0010-infrastructure-vercel-marketplace-db-r2.md))。

**この文書は、オーナーが Vercel / Neon / Cloudflare / Google Cloud の画面で行う設定の手順書**です。コード側の変更だけでは本番は動きません。ここに書いた設定は、リポジトリからは自動で行われません。

## 1. 全体像

| 領域 | 内容 |
|---|---|
| ビルド | Vercel が `vercel.json` の `buildCommand`(`sh scripts/vercel-build.sh`)を実行する。Go を取得して PATH に通し(ビルドイメージに Go が無いため)、DB マイグレーション(`go run ./cmd/migrate`)を適用してから `pnpm run build` する |
| 実行 | Next.js(`experimental.goRoutes`)。`/api/**` は 1 つのキャッチオールの Go Route Handler(`app/api/[[...path]]/route.go`。Hobby の 12 Functions 制限のため。振り分けは `internal/api/routes.go`)、ログインは Auth.js |
| DB | Neon。Production は `main` ブランチ、Preview は Vercel の Neon 連携が作る `preview/<git ブランチ名>` ブランチ([ADR-0011](adr/0011-neon-connection-and-migrations.md)) |
| 録音(任意) | Cloudflare R2。非公開バケット + 署名付き URL(§5)。録音機能そのもの(F-12、#17)は未実装 |
| CI | GitHub Actions(`.github/workflows/ci.yml`、`pull_request` のみ)。lint・型・OpenAPI lint・Vitest・`go vet`・gofmt・Go テスト(Postgres service container)・`pnpm build` |
| CD | Vercel の Git 連携。PR は Preview、`main` は Production にデプロイされる |

## 2. 環境変数一覧

秘密情報はコミットしない。実値はローカルでは `.env.local`(gitignore 済み)、Vercel では Project Settings > Environment Variables に設定する。雛形は [`.env.example`](../.env.example)。

| 名前 | 必須 | 設定先(Vercel の環境) | 内容 |
|---|---|---|---|
| `GCP_PROJECT_ID` | 必須 | Production / Preview | Vertex AI を呼ぶ GCP プロジェクトの ID。**請求先を設定したプロジェクト**にする([仕様 §7、Q10](requirements/03-specification.md)) |
| `GCP_LOCATION` | 任意 | 同上 | 評価生成(`GEMINI_EVAL_MODEL`)の Vertex AI ロケーション。省略時は `global` |
| `GCP_LIVE_LOCATION` | 任意 | 同上 | Live API(`GEMINI_LIVE_MODEL`)のロケーション。省略時は `us-central1`。**`gemini-3.8-live` は `global` に無い**(`us` / `eu` マルチリージョン・`us-central1`・`asia-south1`)ため、`GCP_LOCATION` とは別にしている |
| `GCP_PROJECT_NUMBER` | 必須 | 同上 | Workload Identity Pool を持つプロジェクトの**番号**(ID ではない) |
| `GCP_WORKLOAD_IDENTITY_POOL_ID` / `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID` | 必須 | 同上 | Vercel の OIDC トークンを信頼する Pool / Provider の ID(§3.4) |
| `GCP_SERVICE_ACCOUNT_EMAIL` | 必須 | 同上 | impersonate するサービスアカウント(`roles/aiplatform.user`)。**鍵ファイルは作らない** |
| `LIVE_TICKET_SECRET` | 必須 | 同上 | Live プロキシ接続チケットの署名鍵(32 バイト以上。`openssl rand -base64 32`)。プロキシ(TypeScript)と Go で同じ値を使う。未設定でもサーバーは起動するが、`POST /api/sessions` が 500、`GET /api/live` が 500 になる |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Preview で Deployment Protection を使う場合 | Preview | プロキシから同じデプロイの内部 API を呼ぶためのバイパス値(§3.4)。Protection Bypass for Automation を有効にすると Vercel が設定する |
| `GEMINI_LIVE_MODEL` | 任意 | 同上 | Live API のモデル。省略時は `gemini-3.8-live`(Vertex AI の Gemini Live API の推奨モデル・GA。[ADR-0008](adr/0008-model-selection.md))。**Vertex AI のモデル ID を指定する**(AI Studio の `gemini-4-live` は Vertex に無い)。`gemini-live-2.5-flash-native-audio` なども指定できる。Vercel の環境変数だけで切り替えられる。存在しない ID だと接続直後に上流が 1008(Publisher model … not found)で閉じ、画面は「面接官に接続できませんでした」になる |
| `GEMINI_EVAL_MODEL` | 任意 | 同上 | 評価生成のモデル(Vertex AI のモデル ID)。省略時は `gemini-4-neon` |
| `SESSION_MAX_MINUTES` | 推奨 | Production / Preview | 1 セッションの最大時間(分)。Live の接続チケットの有効期間をこの値までに短くし、利用時間の集計の頭打ちにも使う。**推奨 `30`**。未設定なら 30 分(チケットの既定) |
| `MONTHLY_LIMIT_MINUTES` | 推奨 | Production / Preview | 月間(JST)の利用時間の上限(分)。**推奨 `300`**(月 10 回 × 30 分。音声入出力で約 $0.023/分 → 上限まで使って約 $7/月)。超えても**拒否はしない**(警告のみ)。未設定なら上限なし |
| `MONTHLY_ALERT_RATIO` | 任意 | 同上 | 警告を出す比率(0 より大きく 1 以下)。**既定 `0.8`**(300 分なら 240 分で警告) |
| `DATABASE_URL` | 必須 | Production / Preview | Neon の **pooled** 接続(ホスト名に `-pooler`)。TLS 必須。Neon 連携が自動設定する |
| `DATABASE_URL_UNPOOLED` | 必須(ビルド) | Production / Preview | Neon の **direct** 接続。ビルド時のマイグレーションが使う。Neon 連携が自動設定する |
| `DATABASE_MAX_CONNS` | 任意 | - | 1 インスタンスあたりの接続プールサイズ(省略時 2) |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | 必須 | Production / Preview | Google Cloud の OAuth クライアント(Web)([ADR-0013](adr/0013-google-login-single-owner.md)) |
| `AUTH_SECRET` | 必須 | Production / Preview | セッション署名用。`openssl rand -base64 32`。**Preview でも本番と同じ値にする**(リダイレクトプロキシが state を共有鍵で復号するため。§3.3) |
| `AUTH_REDIRECT_PROXY_URL` | Preview でログインする場合 | Production / Preview | `https://<本番ドメイン>/api/auth`。Preview の Google ログインを本番のコールバック経由にする(§3.3、ADR-0013) |
| `AUTH_PREVIEW_PROJECT` / `AUTH_PREVIEW_TEAM` | 同上 | Production | 本番が転送してよい戻り先を、自プロジェクトの Preview(`<project>-…-<team>.vercel.app`)に限定する。未設定だと他オリジンへの転送を全て拒否する(§3.3) |
| `ALLOWED_EMAIL` | 必須 | Production / Preview | ログインを許可する唯一のメールアドレス |
| `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` | 録音採用時のみ | Production(Preview は別バケット推奨) | §5。4 つ全て設定するか、全て空にする(一部だけだとコードがエラーにする) |
| `NEXT_PUBLIC_API_MOCKING` | **設定しない** | - | `enabled` にすると MSW のモックが有効になる(ローカルでの画面確認用)。**Vercel には設定しないこと** |
| `TEST_DATABASE_URL` | テスト用 | CI / ローカルのみ | Go の DB テストが使う Postgres。Vercel には設定しない |

Neon 連携が設定する変数名が上表と異なる場合は、Vercel の画面で名前を対応づける(ADR-0011 の「要確認」。実際の連携の名前も確認済み。2026-12-04 にマイグレーションが Preview ブランチへ適用されたことは確認済み)。

## 3. 初回セットアップ手順(オーナー作業)

### 3.1 Vercel プロジェクト

1. Vercel で GitHub リポジトリ `o-ga09/interview-gemini-live` を Import する。Framework は Next.js(`vercel.json` に指定済み)。Build Command は `vercel.json` が優先されるため上書きしない。
2. Project Settings > Git で Production Branch が `main` であることを確認する。
3. Project Settings > Environment Variables に §2 の変数を設定する(Neon の 2 変数は §3.2 で自動設定)。
4. Settings > Functions で関数のリージョン(Neon と同じリージョン推奨)と最大実行時間を確認する。Hobby / Pro の上限は [ADR-0010](adr/0010-infrastructure-vercel-marketplace-db-r2.md) の記載。

### 3.2 Neon(Vercel Marketplace)

1. Vercel の Storage から Neon を追加し、プロジェクトに接続する。`DATABASE_URL` / `DATABASE_URL_UNPOOLED` が設定される。
2. 連携の設定で「Create database branch for deployment」を Preview で有効にする(Preview が `main` ブランチの DB を触らないようにするため)。
3. 初回の Production ビルドで、`scripts/vercel-build.sh` が Production(Neon の `main` ブランチ)にマイグレーションを適用する。ビルドログに `migrations applied` が出ることを確認する。

### 3.3 Google ログイン

1. Google Cloud の OAuth クライアント(Web)の「承認済みのリダイレクト URI」に `https://<本番ドメイン>/api/auth/callback/google` を登録する。
2. **Preview でも Google ログインする(Auth.js のリダイレクトプロキシ)**: Preview の URL はブランチごとに変わり、Google はワイルドカードのリダイレクト URI を許可しないため、Google に登録するのは**本番ドメインの 1 件だけ**にし、本番のコールバックを中継にする。流れは「Preview → Google → 本番のコールバック → Preview に戻す」(戻り先は暗号化した state に載る)。Vercel の環境変数に次を設定する(Production と Preview の両方。Auth.js は本番側もプロキシとして動くため、本番にも必要)。

   | 名前 | 値 | 設定先 |
   |---|---|---|
   | `AUTH_REDIRECT_PROXY_URL` | `https://<本番ドメイン>/api/auth` | Production / Preview |
   | `AUTH_SECRET` | **本番と同じ値**(state の暗号化鍵を共有する) | Production / Preview |
   | `AUTH_PREVIEW_PROJECT` | Vercel のプロジェクト名(例: `interview-gemini-live`) | Production |
   | `AUTH_PREVIEW_TEAM` | Vercel のチーム(アカウント)の slug(例: `oga09s-projects`。Preview の URL `<project>-git-<branch>-<team>.vercel.app` の末尾) | Production |

   - **戻り先の限定(オープンリダイレクト対策)**: 本番のコールバックは、転送先が**自プロジェクトの Preview**(`https://<project>-…-<team>.vercel.app`。http・ポート・認証情報つきは不可)でなければ、認可コードを渡さず `/login?error=Configuration` に戻す(`lib/auth/redirect-proxy.ts`)。`AUTH_PREVIEW_*` が未設定の本番は、他オリジンへの転送を全て拒否する(Preview ログインが使えないだけで、本番のログインには影響しない)。
   - ローカルでは設定しない(`http://localhost:3000` は Google に別途登録済みの前提)。
   - **Preview の `AUTH_SECRET` を本番と同じにする**ため、Preview の環境変数は Production のものをコピーする。`AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` / `ALLOWED_EMAIL` も同様に Preview に必要。
   - **確認**: Preview のデプロイでログインボタンを押し、Google の後に本番ドメインを一瞬経由して Preview に戻り、ログインできること(実際の Google ログインはオーナーが確認する)。
   - **動かない場合の代替**: ブランチ固定の URL(`<project>-git-<branch>-<team>.vercel.app`)を Google の承認済みリダイレクト URI に個別に登録し、`AUTH_REDIRECT_PROXY_URL` は設定しない。
3. Vercel 上では `AUTH_TRUST_HOST` は不要(Vercel 以外で動かすときだけ必要)。

### 3.4 Gemini(Vertex AI + Vercel OIDC)

API キーは使わない。Vercel が発行する OIDC トークンを Workload Identity Federation で Google Cloud のアクセストークンに交換する(長期の鍵を持たない)。

```
Vercel の OIDC トークン → STS(連携トークン)→ サービスアカウントを impersonate → Vertex AI 用アクセストークン(約 1 時間、メモリにキャッシュ)
```

**作成手順は [wif-setup.md](wif-setup.md)(gcloud コマンド・Vercel の環境変数・動作確認・トラブルシューティング)。** 概要:

1. **請求先を設定した** GCP プロジェクトで Vertex AI API・IAM Service Account Credentials API・Security Token Service API を有効にする(理由は [仕様 §7](requirements/03-specification.md))。
2. サービスアカウントを作り `roles/aiplatform.user` を付ける。**鍵(JSON)は作らない**。
3. Workload Identity Pool と OIDC Provider を作り、Vercel を信頼させる。条件で **この Vercel プロジェクトの Production / Preview に限定**する。
4. サービスアカウントに、その Pool の主体へ `roles/iam.workloadIdentityUser` を付ける(impersonate を許す)。
5. §2 の `GCP_*` を Vercel の環境変数に設定する。ローカルでは `vercel env pull` した `VERCEL_OIDC_TOKEN`(約 12 時間で失効)が使われる。
6. Live API への接続は、ブラウザ ⇔ 自前の WebSocket プロキシ(`GET /api/live`、`app/api/live/route.ts`)⇔ Vertex AI の Live API で行う。ブラウザへ渡すのは署名付きの接続チケット(`LIVE_TICKET_SECRET` で署名)だけで、システムインストラクションと Google のトークンは渡さない。Go Route Handler は WebSocket を扱えないため、プロキシは TypeScript の Route Handler で実装している。
   - プロキシは、接続チケットを Go の内部 API(`POST /api/internal/live-setup`)に渡して検証し、接続情報(Vertex AI の URL・アクセストークン・setup)を受け取る。内部 API は、`LIVE_TICKET_SECRET` から派生した共有トークン(`x-live-proxy-token`)が無いと 401 を返す(ブラウザが直接呼んでも情報は得られない)。このパスだけログインのゲート(`proxy.ts`)から除外している。
   - プロキシから内部 API への呼び出しは、同じデプロイの URL へのサーバー間通信になる。Preview で **Deployment Protection(Vercel Authentication)** が有効だと弾かれるため、その場合は Protection Bypass for Automation を有効にし、`VERCEL_AUTOMATION_BYPASS_SECRET` を設定する(設定されていればヘッダー `x-vercel-protection-bypass` に付ける)。
   - WebSocket は Fluid Compute が必要(2025-04-23 以降に作ったプロジェクトは既定で有効)。接続は関数の最大実行時間で閉じられるため、クライアントは `?resume=<再開ハンドル>` を付けて再接続する(クライアント側は別 PR)。

Vercel 上の Go Route Handler はリクエストヘッダー `x-vercel-oidc-token` を受け取れることを確認済み(オーナー)。受け取れない場合は評価生成とセッション作成が 502 になる。

### 3.5 デプロイ後の確認(スモークテスト)

| 確認 | 期待 |
|---|---|
| `GET https://<ドメイン>/api/health` | `{"status":"ok"}`(認証不要) |
| `GET https://<ドメイン>/api/sessions`(未ログイン) | 401 |
| ブラウザで `https://<ドメイン>/` | `/login` に飛ぶ。許可メールの Google アカウントでログインできる。別アカウントは `AccessDenied` |
| 設定画面(S-8) | 開ける。プロフィール・スキル一覧(標準スキルが出る)が読み込める |
| 練習開始 | `POST /api/sessions` が 201(接続チケットを返す)。評価生成は Vertex AI を OIDC で呼ぶ(§3.4 の `GCP_*` と WIF が必要)。Go Route Handler での OIDC トークン受け取りと、Neon・Vertex AI の実接続は確認済み(オーナー) |
| 利用時間(S-8 の「今月の利用時間」) | 今月の利用時間が「上限 300 分」とともに表示される。上限を超えても練習は止まらず、警告だけが出る |

### 3.6 利用時間の上限(オーナー作業)

[ADR-0015](adr/0015-gemini-paid-tier-and-usage-limits.md) の推奨値を Vercel に設定する(コードの変更は不要)。

1. Vercel の Project Settings > Environment Variables で、**Production と Preview の両方**に次を追加する。

   | 名前 | 値 |
   |---|---|
   | `SESSION_MAX_MINUTES` | `30` |
   | `MONTHLY_LIMIT_MINUTES` | `300` |
   | `MONTHLY_ALERT_RATIO` | `0.8`(省略時も 0.8) |

2. 再デプロイする(環境変数はデプロイ時に取り込まれる。既存のデプロイには反映されない)。
3. S-8(設定・プライバシー)の「今月の利用時間」に上限が出ることを確認する(`GET /api/usage` の `limits` でも確認できる)。
4. 月間上限は**警告のみ**で、超えてもセッションは作れる(L1)。警告は S-8 と、セッション作成時の Vercel ログ(`monthly usage alert`)に出る。費用の最終防衛線は Google Cloud 側の請求アラートで、こちらもオーナーが設定する。

値を変えるときも同じ手順で、再デプロイする。


### 3.7 保存期間と自動削除(オーナー作業)

古い面接の記録が溜まり続けないよう、保存期間(既定 180 日)を過ぎたセッションを毎日自動で削除する([ADR-0012](adr/0012-personal-data-retention-and-snapshot.md) の C2)。

1. Vercel の **Production** に `CRON_SECRET` を追加する(`openssl rand -base64 32`)。必要なら `RETENTION_DAYS` も(省略時 180)。
2. 再デプロイする。`vercel.json` の `crons`(毎日 18:00 UTC = 03:00 JST)が `GET /api/internal/cleanup` を呼ぶ。Cron は **Production にだけ**実行され、Preview では動かない。
3. Vercel の Project > Settings > Cron Jobs で登録を確認し、「Run」で手動実行できる。ログに `expired sessions deleted`(件数のみ。ID や本文は出さない)が出る。
4. 削除対象は、開始から保存日数を過ぎた**セッションごと**(文字起こし・評価・プロフィールのスナップショット・録音メタデータ)。プロフィール本体と自作スキルは対象外(手動削除)。R2 の録音オブジェクトは未実装のため残る(録音を採用する場合、`expires_at` と R2 のライフサイクルルールを同じ日数に揃える。§5)。

**Neon のバックアップ・PITR に削除済みデータが残る期間**: Neon の履歴ウィンドウ(復元できる期間)の間は、削除したデータも履歴に残る。Free プラン 6 時間(固定)、Launch は既定 1 日(最大 7 日)、Scale は既定 1 日(最大 30 日)([Neon: History window](https://neon.com/docs/introduction/restore-window)。2026-12-06 確認)。つまり削除は履歴ウィンドウの分だけ遅れて完全になる(Free なら最大 6 時間)。保存期間(180 日)に比べて十分短いため追加の対応はしない。全データ削除(S-8)も同様。

### 3.8 個人情報列の暗号化(オーナー作業。任意)

DB が漏えいしても本文が読まれないよう、プロフィール(`profiles.*`)・文字起こし本文(`transcript_turns.text`)・プロフィールのスナップショット(`sessions.profile_snapshot`)をアプリ側で暗号化する([ADR-0012](adr/0012-personal-data-retention-and-snapshot.md) の A2)。鍵を設定したときだけ有効で、未設定なら従来どおり平文。スキーマの変更はない。暗号化した列は検索・集計できない(現状、本文検索の機能は無い)。

**有効にする手順**

1. 鍵を作る: `openssl rand -base64 32`
2. **鍵をバックアップする(先にやる)**: パスワードマネージャーなど、Vercel とは別の場所に保存する。**鍵を失うと暗号化したデータは復元できない**(復元できないときは、S-8 の「すべてのデータを削除」でやり直す。削除は鍵が無くても動く)。
3. Vercel の Production と Preview に `DATA_ENCRYPTION_KEY` を設定して再デプロイする。以後の新しい書き込みが暗号化される。既存の平文データは、そのまま読める(接頭辞の無い値は平文として扱う)。
4. 既存データを暗号化する(1 回): ローカルで `vercel env pull` した上で、本番の接続先と鍵を指定して実行する。

   ```bash
   DATABASE_URL_UNPOOLED=<本番の direct 接続> DATA_ENCRYPTION_KEY=<鍵> go run ./cmd/reencrypt
   # re-encrypted: profiles=1 sessions=12 transcript_turns=180
   ```

   - **手順 3 の再デプロイが完了してから**実行する(古いデプロイは暗号文を読めないため)。
   - 1 トランザクションで行うので、失敗しても一部だけ書き換わらない。既に暗号化済みの行は触らないので、何度実行してもよい。
   - 実行前に Neon のブランチ(またはバックアップ)を作っておくと安全。
5. 確認: 履歴・プロフィールが従来どおり表示される。DB の直接参照(Neon の SQL エディタ)では `self_pr` などが `enc:v1:…` になっている。

**鍵を更新する手順**

1. 新しい鍵を作って**バックアップ**する。
2. Vercel で、新しい鍵を `DATA_ENCRYPTION_KEY`、これまでの鍵を `DATA_ENCRYPTION_KEY_PREVIOUS` に設定して再デプロイする(旧鍵のデータも読める)。
3. 手順 4 と同じ `cmd/reencrypt` を、新しい鍵と `DATA_ENCRYPTION_KEY_PREVIOUS=<旧鍵>` で実行する。
4. 完了後に `DATA_ENCRYPTION_KEY_PREVIOUS` を外す。旧鍵は、Neon の履歴ウィンドウ(§3.7)が過ぎるまで念のため保管する。

**注意**: Neon の履歴ウィンドウ(§3.7)の間は、暗号化前の平文が履歴に残る。鍵の値はログ・エラーに出さない(不正な値は変数名だけを示して起動に失敗する)。

## 4. CI/CD

* **CI**(`.github/workflows/ci.yml`): `pull_request` のみで実行(main への push では実行しない)。Postgres 17 の service container で DB テストも実行する。サードパーティ actions はコミット SHA で固定している(更新は Dependabot がまとめて PR にする。`.github/dependabot.yml`)。ワークフローの権限は `contents: read` のみ。長期キーはリポジトリに置かない(Vercel の環境変数に置く)。
* **CD**: Vercel の Git 連携。PR ごとに Preview、`main` へのマージで Production。デプロイ時のマイグレーションは `scripts/vercel-build.sh`。
* **推奨(オーナー作業)**: GitHub の Settings > Branches で `main` に保護ルールを付け、`CI / web` を必須チェックにする(CI が落ちた変更が Production に入らないようにする)。
* **ロールバック**: Vercel の Deployments から過去のデプロイを Promote(Instant Rollback)できる。**DB のマイグレーションは戻らない**ため、マイグレーションは後方互換で書く(ADR-0011)。

## 5. Cloudflare R2(録音を採用する場合のみ)

録音保存(F-12)は**実装済み**(Issue #17、仕様 §9 Q7)。S-8 の「練習音声を録音して保存する」をオンにした練習だけ、録音を R2 に保存する。**R2 を設定しなければ録音は使えず**(保存を試みても 503 になるだけで、練習・評価・文字起こしには影響しない)、その間は環境変数を空のままにしてよい。

* コード: `internal/external/r2`(署名付き URL の発行と、サーバーからの削除。外部ライブラリなし)。API は `POST/GET/DELETE /api/sessions/{id}/recording` と `POST …/recording/complete`。ブラウザが面接中の音声(あなたと面接官を 1 本に混ぜたもの)を MediaRecorder で録音し、終了後に署名付き URL で R2 へ直接 PUT する。再生は署名付き GET URL(1 時間有効)で、履歴の詳細(S-6)から再生・削除できる。
* 方針([仕様 §7](requirements/03-specification.md)): バケットは**非公開**。ブラウザが録音を署名付き URL で R2 に直接 PUT し、サーバーは音声を経由しない。録音には保存期間(`recordings.expires_at`)を設ける。

### 設定手順(オーナー作業)

1. Cloudflare ダッシュボード > R2 でバケットを作成する(例: `interview-recordings`)。**パブリックアクセス(r2.dev・カスタムドメイン)は有効にしない**。
2. R2 > Manage API Tokens で、**このバケットに限定した Object Read & Write** の API トークンを作る。表示される Access Key ID / Secret Access Key と、Account ID を `R2_*` に設定する。Secret は再表示できない。
3. バケットの CORS を設定する(ブラウザからの PUT のため)。

   ```json
   [
     {
       "AllowedOrigins": ["https://<本番ドメイン>"],
       "AllowedMethods": ["PUT", "GET"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

4. 期限切れの録音を R2 側でも消すため、バケットのオブジェクトライフサイクルルールで **`RETENTION_DAYS` と同じ日数(既定 180 日)** を設定する(Cloudflare ダッシュボード > R2 > バケット > Settings > Object lifecycle rules。プレフィックス `recordings/`)。DB 側の `expires_at` は作成から `RETENTION_DAYS` 日後で、日次の定期削除(§3.7)が R2 のオブジェクトも消す。ライフサイクルルールは、定期削除が失敗したときの保険になる。
5. Preview では本番バケットを使わない(別バケット、または R2 を設定しない)。

### 注意

* 署名付き URL は R2 の S3 API ドメイン(`<account>.r2.cloudflarestorage.com`)でのみ使える(カスタムドメインでは使えない、と Cloudflare の docs に記載。採用時に再確認)。
* 署名付き URL は秘密情報として扱い、ログに出さない。有効期間は短く(分単位)する。
* オブジェクトキーに個人情報を含めない(セッション ID など不透明な値にする)。
* 録音のオブジェクトは、録音の削除・セッションの削除・全データ削除(S-8)・保存期間の定期削除(§3.7)で、サーバーが R2 からも削除する(署名付き DELETE)。R2 の削除に失敗した場合、録音単体の削除は行を残して再試行でき、それ以外は警告ログ(件数のみ)に残してライフサイクルルールが消す。
* アップロード完了の通知(`…/recording/complete`)では、サーバーが R2 へ署名付き HEAD を送り、オブジェクトが実在し空でないことを確かめてから「完了」にする(未アップロードなら 409)。
* アップロード URL では**ファイルサイズを制限できない**(署名付き PUT の仕様)。個人利用のため、上限は面接時間(最大 30 分)に任せる。
* ブラウザは `MediaRecorder` に対応している必要がある(Chrome・Firefox は webm、Safari は mp4)。対応しない・マイクの許可が無い場合は、録音せずに通常どおり練習できる。
* 面接の途中でマイクを切ると(ミュート)、その間はあなたの声が録音されない。

## 6. 残りの作業

* Preview のログイン(§3.3)の実装(Issue 参照)。
* 録音(F-12)の動作は、実際のブラウザ(マイク・R2)での確認が必要(オーナー作業。§5 の設定後、録音をオンにして 1 回練習し、履歴の詳細で再生できること、削除できることを確認する)。

## 7. 参考

* [README](../README.md) / [ADR-0010](adr/0010-infrastructure-vercel-marketplace-db-r2.md) / [ADR-0011](adr/0011-neon-connection-and-migrations.md) / [ADR-0013](adr/0013-google-login-single-owner.md)
