# interview-gemini-live

Gemini Live API を使った、AI 相手の**面接練習アプリ**。自分自身が使う個人用(主に転職面接、日本語のみ)。

## 何を解決するか

面接を練習したいが、一人では練習できない、またはやり方が分からない。
本アプリは、AI 面接官と**音声でリアルタイムに**対話し、**自分の経歴・志望先を踏まえた**練習ができ、**面接官のタイプ・質問観点・評価基準を「スキル」として差し替え**られることを目指す。

## 技術構成

| 領域 | 採用 | 詳細 |
|---|---|---|
| フレームワーク | Next.js 16.5(Turbopack) | [ADR-0002](docs/adr/0002-nextjs-with-go-route-handlers.md) |
| API | Go Route Handler(Echo v5 + GORM。`app/api/[[...path]]/route.go`) | [API 仕様](docs/api/README.md) |
| リアルタイム音声 | Gemini Live API(Vertex AI、Workload Identity Federation で認証) | [ADR-0003](docs/adr/0003-gemini-live-api.md) / [ADR-0005](docs/adr/0005-live-api-connection-and-auth.md) |
| チャット UI | assistant-ui | [ADR-0004](docs/adr/0004-assistant-ui-for-chat-ui.md) |
| スタイル | Tailwind CSS | [デザイン](docs/design/README.md) |
| 認証 | Auth.js(Google ログイン、本人 1 名のみ) | [ADR-0013](docs/adr/0013-google-login-single-owner.md) |
| インフラ | Vercel + Neon(Postgres)+ Cloudflare R2 | [ADR-0010](docs/adr/0010-infrastructure-vercel-marketplace-db-r2.md) |

## クイックスタート

前提: Node.js 20.9 以上、pnpm、Go 1.27.4(`route.go` のコンパイルに必要)、Docker(DB をローカルで動かす場合)。

```bash
pnpm install
cp .env.example .env.local   # 値を設定(秘密情報はコミットしない)
pnpm dev                     # http://localhost:3000
```

Google ログイン・DB・Vertex AI の設定など、手元で動かすための詳細は [開発ガイド](docs/development.md)。

| コマンド | 内容 |
|---|---|
| `pnpm lint` / `pnpm format` | oxlint + oxfmt による lint / format(Markdown は対象外) |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest |
| `pnpm test:go` | Go のテスト |
| `pnpm build` | 本番ビルド(Go ルートのコンパイルを含む) |
| `pnpm db:migrate` | DB マイグレーション適用 |
| `pnpm mock:live` | Live API のモックサーバー起動 |
| `pnpm api:lint` / `pnpm api:build` | OpenAPI の lint / Redoc ビルド |

## API 仕様(OpenAPI)

- 公開ドキュメント(Redoc): <https://o-ga09.github.io/interview-gemini-live/>
- OpenAPI 定義(正本): [docs/api/openapi.yaml](docs/api/openapi.yaml)
- 読み物としての要約・モックの使い方: [docs/api/README.md](docs/api/README.md)

## ドキュメント

| 文書 | 内容 |
|---|---|
| [docs/requirements/01-problem-and-needs.md](docs/requirements/01-problem-and-needs.md) | 課題・ペルソナ・要求 |
| [docs/requirements/02-requirements.md](docs/requirements/02-requirements.md) | 機能要件・非機能要件・優先度 |
| [docs/requirements/03-specification.md](docs/requirements/03-specification.md) | 画面・セッションの流れ・データ・スキル機構・プライバシー・音声保存方針 |
| [docs/api/README.md](docs/api/README.md) | API 仕様(OpenAPI・モック) |
| [docs/development.md](docs/development.md) | 開発ガイド(ログイン・DB・プライバシー/ログ・練習画面クライアント・手元での確認) |
| [docs/deploy.md](docs/deploy.md) | デプロイ手順(Vercel / Neon / R2)・環境変数一覧・CI/CD |
| [docs/wif-setup.md](docs/wif-setup.md) | Workload Identity Federation のセットアップ |
| [docs/design/README.md](docs/design/README.md) | デザイン方針 |
| [docs/adr/README.md](docs/adr/README.md) | ADR 一覧と追加手順(MADR 4.0) |

## ライセンス

Copyright (c) 2026 o-ga09. All Rights Reserved.

本リポジトリのコード・ドキュメントは、著作権者の許諾なく使用・複製・改変・再配布できません。
