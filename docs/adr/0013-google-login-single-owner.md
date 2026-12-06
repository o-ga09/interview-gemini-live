---
status: "accepted"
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

### Preview でのログイン(更新 2026-12-06、Issue #46)

Google はリダイレクト URI のワイルドカードを許可せず、Preview の URL はブランチごとに変わる。オーナー方針(Preview でも Google ログインを使う)に従い、**Auth.js v5 のリダイレクトプロキシ**を使う。

* Google に登録する URI は本番の `https://<本番ドメイン>/api/auth/callback/google` の **1 件だけ**。
* Production / Preview の両方に `AUTH_REDIRECT_PROXY_URL=https://<本番ドメイン>/api/auth` を設定し、`AUTH_SECRET` は本番と同じ値にする(`auth.ts` の変更は不要。Auth.js がこの環境変数を読む。`next-auth@5.0.0-beta.32`、`@auth/core@0.41.3` で確認)。Preview → Google → 本番のコールバック → Preview の順で戻る。戻り先は `AUTH_SECRET` で暗号化・署名された state に載るため、第三者は偽造できない。
* **戻り先の限定**: Auth.js 自体は戻り先のドメインを制限しない。そこで本番のコールバック(`app/api/auth/[...nextauth]/route.ts`)で、転送先が**自プロジェクトの Preview**(`https://<project>-…-<team>.vercel.app`。`AUTH_PREVIEW_PROJECT` / `AUTH_PREVIEW_TEAM` で指定)でなければ認可コードを渡さず `/login?error=Configuration` に戻す(`lib/auth/redirect-proxy.ts`。設定が無ければ他オリジンへの転送を全て拒否)。ローカルで、state を偽造して(同じ `AUTH_SECRET` で)コールバックを叩き、Preview 風の URL へは転送され、別ドメインは拒否されることを確認した。
* 実際の Google ログイン(Preview → 本番 → Preview)の通しの確認は、Google の認証が要るためオーナーが Preview で行う(手順: deploy.md §3.3)。動かない場合の代替は、ブランチ固定 URL(`<project>-git-<branch>-<team>.vercel.app`)を個別に登録する。
* Bad: Preview の `AUTH_SECRET` が本番と同じになるため、Preview 側の漏えいが本番のセッション偽造に直結する。個人利用で Preview は自分しか使わないため許容する。

### Consequences

* Good, because OAuth/OIDC の検証とセッション処理を自前で保守しなくてよい
* Bad, because beta 版への依存
* Bad, because セッションの即時失効はできない(`AUTH_SECRET` のローテーションで全失効)
* Good, because Preview でも Google ログインできる(下の更新を参照)。Google に登録する URI は本番の 1 件だけ
* Bad, because Preview の設定(`AUTH_SECRET` を本番と共有など)が必要

## More Information

* ログイン画面は画面設計 Artifact に未掲載。最小構成(カード + ボタン)で実装しており、Artifact への追加は別途。
