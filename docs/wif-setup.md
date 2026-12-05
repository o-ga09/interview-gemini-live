# Workload Identity Federation(WIF)セットアップ手順

Vercel が発行する OIDC トークンを Google Cloud のアクセストークンに交換し、Vertex AI(Gemini)を**鍵ファイルなし**で呼ぶための手順。背景は [ADR-0005](adr/0005-live-api-connection-and-auth.md)、全体の手順は [deploy.md §3.4](deploy.md)。

```
Vercel OIDC トークン
  → STS(token-exchange)で連携トークンに交換
  → サービスアカウントを impersonate(generateAccessToken)
  → Vertex AI 用アクセストークン(約 1 時間。コード側で 5 分前に更新しメモリにキャッシュ)
```

実装は `internal/external/gcpauth`。Vercel の OIDC トークンはリクエストヘッダー `x-vercel-oidc-token`(なければ `VERCEL_OIDC_TOKEN_FILE` → `VERCEL_OIDC_TOKEN`)から読む。

> **検証状況**: gcloud のコマンドと Vercel の Issuer / Audience / `sub` の形式は公式ドキュメントに基づくが、**実環境では未検証**。差異があれば Vercel の [GCP 連携ガイド](https://vercel.com/docs/security/secure-backend-access/oidc/gcp)を正とし、この文書を直す。

## 0. 前提

- `gcloud` にログイン済みで、対象プロジェクトのオーナー(または IAM 管理権限)であること。
- 対象 GCP プロジェクトに**請求先**が設定されていること(個人情報を送るため。[仕様 §7](requirements/03-specification.md)、ADR-0015)。
- Vercel のチームスラッグとプロジェクト名を確認しておく(Vercel の Settings > General)。

以降のコマンドは次の変数を設定した前提。

```bash
export PROJECT_ID="<GCP プロジェクト ID>"
export TEAM_SLUG="<Vercel チームスラッグ>"          # 個人アカウントはユーザー名
export VERCEL_PROJECT="<Vercel プロジェクト名>"
export POOL_ID="vercel"
export PROVIDER_ID="vercel"
export SA_NAME="interview-gemini"

export PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
export SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
```

`GCP_PROJECT_NUMBER` は **プロジェクト ID ではなく番号**(`$PROJECT_NUMBER`)。

## 1. API を有効にする

```bash
gcloud services enable \
  aiplatform.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  --project "$PROJECT_ID"
```

| API | 用途 |
|---|---|
| `aiplatform.googleapis.com` | Vertex AI(Gemini の生成・Live API) |
| `sts.googleapis.com` | OIDC トークンの交換 |
| `iamcredentials.googleapis.com` | サービスアカウントの impersonate |

## 2. サービスアカウントを作る

**鍵(JSON)は作らない。**

```bash
gcloud iam service-accounts create "$SA_NAME" \
  --project "$PROJECT_ID" \
  --display-name "interview-gemini (Vercel WIF)"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:${SA_EMAIL}" \
  --role roles/aiplatform.user
```

## 3. Workload Identity Pool と OIDC Provider を作る

```bash
gcloud iam workload-identity-pools create "$POOL_ID" \
  --project "$PROJECT_ID" --location global \
  --display-name "Vercel"

gcloud iam workload-identity-pools providers create-oidc "$PROVIDER_ID" \
  --project "$PROJECT_ID" --location global \
  --workload-identity-pool "$POOL_ID" \
  --issuer-uri "https://oidc.vercel.com/${TEAM_SLUG}" \
  --allowed-audiences "https://vercel.com/${TEAM_SLUG}" \
  --attribute-mapping "google.subject=assertion.sub,attribute.project=assertion.project,attribute.environment=assertion.environment" \
  --attribute-condition "assertion.project == '${VERCEL_PROJECT}' && assertion.environment in ['production','preview']"
```

- `--attribute-condition` が**この Vercel プロジェクトの Production / Preview だけ**に絞る防御線。省略しない。
- Preview を許可したくない場合は `['production']` にする(その場合 Preview では Gemini が使えない)。
- Issuer を Vercel の「Team」モードにしている前提。「Global」モードの場合は Vercel のガイドの値(`https://oidc.vercel.com` など)に合わせる。

## 4. サービスアカウントの impersonate を許可する

Pool のうち、この Vercel プロジェクトの主体だけに許す。

```bash
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
  --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/attribute.project/${VERCEL_PROJECT}"
```

## 5. Vercel に環境変数を設定する

Production と Preview の両方に設定する(値は秘密ではないが、リポジトリには置かない)。

```bash
echo "$PROJECT_ID"      | vercel env add GCP_PROJECT_ID production
echo "global"           | vercel env add GCP_LOCATION production         # 省略時は global
echo "$PROJECT_NUMBER"  | vercel env add GCP_PROJECT_NUMBER production
echo "$POOL_ID"         | vercel env add GCP_WORKLOAD_IDENTITY_POOL_ID production
echo "$PROVIDER_ID"     | vercel env add GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID production
echo "$SA_EMAIL"        | vercel env add GCP_SERVICE_ACCOUNT_EMAIL production
openssl rand -base64 32 | vercel env add LIVE_TICKET_SECRET production    # 接続チケットの署名鍵
# preview にも同じ値を追加する(vercel env add ... preview)
```

Vercel の Settings > Environment Variables から設定してもよい。Vercel の OIDC トークン(`VERCEL_OIDC_TOKEN` とリクエストヘッダー)はプロジェクトで OIDC が有効なら自動で付く(Settings > Security > Secure Backend Access with OIDC Federation)。

## 6. 動作確認

### 6.1 ローカルで STS の交換を確認する

```bash
vercel env pull .env.local          # VERCEL_OIDC_TOKEN(約 12 時間で失効)が入る
set -a; source .env.local; set +a

AUDIENCE="//iam.googleapis.com/projects/${PROJECT_NUMBER}/workloadIdentityPools/${POOL_ID}/providers/${PROVIDER_ID}"
curl -s https://sts.googleapis.com/v1/token \
  -d grant_type=urn:ietf:params:oauth:grant-type:token-exchange \
  -d requested_token_type=urn:ietf:params:oauth:token-type:access_token \
  -d subject_token_type=urn:ietf:params:oauth:token-type:jwt \
  -d scope=https://www.googleapis.com/auth/cloud-platform \
  --data-urlencode "audience=${AUDIENCE}" \
  --data-urlencode "subject_token=${VERCEL_OIDC_TOKEN}" | head -c 200
```

`access_token` が返れば Pool・Provider・条件は正しい(トークン本体は貼り付け・保存しない)。

### 6.2 デプロイ後に確認する

[deploy.md §3.5](deploy.md) のスモークテスト。練習開始(`POST /api/sessions`)が 201、評価生成が成功すれば、OIDC → Vertex AI まで通っている。

## 7. トラブルシューティング

| 症状 | 原因の候補 |
|---|---|
| STS が `invalid_grant` / audience 不一致 | `--allowed-audiences` と、トークンの `aud` が違う。トークンの payload(JWT の中央部)を base64 デコードして `iss` / `aud` / `sub` / `project` / `environment` を確認する |
| STS が `attribute condition` 違反 | `--attribute-condition` のプロジェクト名・環境名が違う(`environment` は `production` / `preview` / `development`) |
| `generateAccessToken` が 403 | §4 の `roles/iam.workloadIdentityUser` の `--member`(番号・Pool ID・プロジェクト名)の誤り。`iamcredentials.googleapis.com` が無効 |
| Vertex AI が 403 | サービスアカウントに `roles/aiplatform.user` が無い。`aiplatform.googleapis.com` が無効。請求先が未設定 |
| 評価生成・セッション作成が 502 | `GCP_*` の未設定、または Go Route Handler がヘッダー `x-vercel-oidc-token` を受け取れていない(未検証事項。deploy.md §3.4) |
| ローカルで 502 | `VERCEL_OIDC_TOKEN` の期限切れ。`vercel env pull` をやり直す |

## 8. 後片付け・失効

- 連携を止める: Pool の Provider を無効化または削除する(`gcloud iam workload-identity-pools providers delete`)。
- 長期の鍵は存在しないため、鍵のローテーションは不要。`LIVE_TICKET_SECRET` を変えると発行済みの接続チケットは無効になる。
