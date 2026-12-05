---
status: "proposed"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# アクセス制御は Google ログイン(許可メールアドレス 1 件)とする

## Context and Problem Statement

公開 URL の `POST /api/sessions` はエフェメラルトークンを発行し、他人に叩かれると API 料金が本人に課金される([ADR-0009](0009-personal-use-scope.md)、[03-specification.md §9 Q1](../requirements/03-specification.md))。ユーザーアカウントを作らずに、本人だけが使える最小のアクセス制御をどうするか。

## Considered Options

* A. Google ログイン(OIDC)+ 許可メールアドレス 1 件(環境変数)
* B. Vercel のデプロイ保護
* C. 共有シークレット(固定パスワード)

## Decision Outcome

Chosen option: "A", because 本人の Google アカウントでのみ入れ、パスワード管理が不要で、Preview/Production のどちらでも同じ仕組みで動くため。ユーザーテーブルは作らない(ADR-0009 を維持)。

* 認可コード + PKCE + state + nonce。ID トークンは Google の JWKS で署名・issuer・audience・nonce を検証する。
* `email_verified` が true で、メールが `ALLOWED_EMAIL` と一致する場合のみセッションを発行する。
* セッションは `SESSION_SECRET` で署名した JWT(HS256)を httpOnly / SameSite=Lax の Cookie に入れる(有効期間 7 日)。DB には保存しない。
* `proxy.ts` が `/login`・`/auth/google*`・`/api/health` 以外を保護する。未ログインのページは `/login` へ、`/api/*` は 401。
* 実装は `jose` のみを追加し、認証ライブラリ(Auth.js 等)は使わない(単一ユーザー・Google のみで、必要な範囲が小さいため)。

### 環境変数

| 名前 | 内容 |
|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google Cloud の OAuth クライアント(Web) |
| `ALLOWED_EMAIL` | ログインを許可する唯一のメールアドレス |
| `SESSION_SECRET` | セッション署名用(32 文字以上。例: `openssl rand -base64 48`) |

Google Cloud 側で、承認済みリダイレクト URI に `<オリジン>/auth/google/callback` を登録する(ローカルは `http://localhost:3000/auth/google/callback`)。Vercel の Preview はオリジンが変わるため、使う場合は URI を追加する。

### Consequences

* Good, because 本人以外はトークン発行 API に到達できない
* Bad, because セッションの即時失効はできない(`SESSION_SECRET` のローテーションで全失効)
* Bad, because Preview デプロイごとにリダイレクト URI の登録が必要

## More Information

* ログイン画面は画面設計 Artifact に未掲載。最小構成(カード + ボタン)で実装しており、Artifact への追加は別途。
