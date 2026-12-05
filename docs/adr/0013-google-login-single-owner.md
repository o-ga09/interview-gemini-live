---
status: "proposed"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# アクセス制御は Auth.js の Google ログイン(許可メールアドレス 1 件)とする

## Context and Problem Statement

公開 URL の `POST /api/sessions` は Live API の接続チケットを発行し(決定時はエフェメラルトークン。[ADR-0005](0005-live-api-connection-and-auth.md) の更新を参照)、他人に叩かれると API 料金が本人に課金される([ADR-0009](0009-personal-use-scope.md)、[03-specification.md §9 Q1](../requirements/03-specification.md))。ユーザーアカウントを作らずに、本人だけが使える最小のアクセス制御をどうするか。

## Considered Options

* A. Auth.js(next-auth v5)の Google ログイン + 許可メールアドレス 1 件(環境変数)
* B. OIDC の自前実装(`jose` のみ使用)
* C. Vercel のデプロイ保護
* D. 共有シークレット(固定パスワード)

## Decision Outcome

Chosen option: "A", because 本人の Google アカウントでのみ入れ、パスワード管理が不要で、OAuth/OIDC の検証(state・PKCE・nonce・ID トークン)とセッション管理を実績あるライブラリに任せられるため。ユーザーテーブルは作らない(ADR-0009 を維持)。B は一度実装したが、セキュリティ上重要な部分を自前で保守するより、ライブラリに寄せる方針に変更した。

* `auth.ts` で Google プロバイダ + JWT セッション(7 日、DB なし)を設定する。
* `signIn` コールバックで `email_verified` が true かつメールが `ALLOWED_EMAIL` と一致する場合のみ許可する。それ以外は `/login?error=AccessDenied`。
* `proxy.ts` が `/login`・`/api/auth/*`・`/api/health` 以外を保護する。未ログインのページは `/login` へ、`/api/*` は 401。
* ログインは `/login` の Server Action(`signIn("google")`)から開始する。

### 注意

* `next-auth@5` は **beta**(`5.0.0-beta.32` に固定)。Next.js 16 は peerDependencies で許容されている。破壊的変更があり得るためバージョンは固定し、更新は手動で行う。

### 環境変数

| 名前 | 内容 |
|---|---|
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | Google Cloud の OAuth クライアント(Web) |
| `AUTH_SECRET` | セッション署名用(例: `openssl rand -base64 32`) |
| `ALLOWED_EMAIL` | ログインを許可する唯一のメールアドレス |

Google Cloud 側で、承認済みリダイレクト URI に `<オリジン>/api/auth/callback/google` を登録する(ローカルは `http://localhost:3000/api/auth/callback/google`)。Vercel 以外で動かす場合は `AUTH_TRUST_HOST=true` が必要。

### Consequences

* Good, because OAuth/OIDC の検証とセッション処理を自前で保守しなくてよい
* Bad, because beta 版への依存
* Bad, because セッションの即時失効はできない(`AUTH_SECRET` のローテーションで全失効)
* Bad, because Preview デプロイごとにリダイレクト URI の登録が必要

## More Information

* ログイン画面は画面設計 Artifact に未掲載。最小構成(カード + ボタン)で実装しており、Artifact への追加は別途。
