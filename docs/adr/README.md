# Architecture Decision Records

[MADR 4.0](https://adr.github.io/madr/) 形式で技術的な意思決定を記録する([ADR-0001](0001-use-madr-for-adrs.md))。見出しは MADR 公式の英語構造に準拠し、本文は日本語で書く。

## 一覧

| 番号 | タイトル | ステータス | 日付 |
|---|---|---|---|
| [0000](0000-template.md) | テンプレート(MADR 4.0 full) | - | - |
| [0001](0001-use-madr-for-adrs.md) | ADR の記録形式に MADR 4.0 を採用する | accepted | 2026-12-03 |
| [0002](0002-nextjs-with-go-route-handlers.md) | Next.js 16.5 を採用し、Route Handler は Go で実装する | accepted | 2026-12-03 |
| [0003](0003-gemini-live-api.md) | リアルタイム音声対話に Gemini Live API を使用する | accepted | 2026-12-03 |
| [0004](0004-assistant-ui-for-chat-ui.md) | チャット UI に assistant-ui を使用する(スタイルは Tailwind) | accepted | 2026-12-03 |
| [0005](0005-live-api-connection-and-auth.md) | Live API への接続はブラウザ直結 + エフェメラルトークンを推奨する | superseded(OIDC + サーバープロキシに変更。本文冒頭の更新を参照) | 2026-12-03 |
| [0006](0006-design-system-tavinikkiy-color-override.md) | デザインは TaviNikkiy Design System をベースに、カラースキーマのみ変更する | accepted | 2026-12-05 |
| [0007](0007-infrastructure-cloud-run-tidb-r2.md) | インフラは Cloud Run + TiDB + Cloudflare R2 とする | superseded by ADR-0010 | 2026-12-03 |
| [0008](0008-model-selection.md) | 使用モデル: gemini-4-neon(オーナー指定)の位置づけと Live 用モデル | accepted | 2026-12-05 |
| [0009](0009-personal-use-scope.md) | 個人利用を前提とし、マルチユーザー・共有・課金プランを対象外とする | accepted | 2026-12-03 |
| [0010](0010-infrastructure-vercel-marketplace-db-r2.md) | インフラは Vercel + Neon(Vercel Marketplace)+ Cloudflare R2 とする(0007 を置き換え) | accepted | 2026-12-03 |
| [0011](0011-neon-connection-and-migrations.md) | Neon への接続は GORM(pgx)+ pooled 接続、マイグレーションは sql-migrate(direct 接続)とする | accepted | 2026-12-05 |
| [0012](0012-personal-data-retention-and-snapshot.md) | 個人情報の保護・保存期間・削除手順と Profile スナップショットの方針案 | accepted | 2026-12-05 |
| [0013](0013-google-login-single-owner.md) | アクセス制御は Auth.js の Google ログイン(許可メールアドレス 1 件)とする | accepted | 2026-12-05 |
| [0014](0014-skill-definition-format.md) | スキルの定義形式は検証つきの JSON とし、標準スキルはリポジトリに同梱して DB に同期する | accepted | 2026-12-05 |
| [0015](0015-gemini-paid-tier-and-usage-limits.md) | Gemini API は Paid tier で運用し、利用量(時間)の上限は設定値として下地だけ用意する | accepted | 2026-12-05 |
| [0016](0016-evaluation-after-session.md) | 評価は終了後に別のテキストモデルで生成する(案 B)。文字起こしの保存は opt-in | accepted | 2026-12-05 |

ステータス: `proposed`(提案中)/ `accepted` / `rejected` / `deprecated` / `superseded by ADR-NNNN`。
0002〜0004、0009、0010 の **accepted は「技術の採用」についてのオーナー指定**であり、各 ADR 内の確認事項(Go Route Handlers の制約、採用モデル、assistant-ui と音声の連携など)は、確認結果を各 ADR に追記しています。

## 追加手順

1. 次の連番(4 桁)を決める。ファイル名は `NNNN-kebab-case-title.md`。
2. [0000-template.md](0000-template.md) をコピーし、frontmatter(`status` / `date` / `decision-makers`)と各節を埋める。使わない任意要素は削除してよい。
3. 初めは `status: "proposed"`。合意後に `accepted` へ更新し、`date` を更新する。
4. この README の一覧表に行を追加する。
5. 過去の決定を覆す場合は、新しい ADR を作り、旧 ADR を `superseded by ADR-NNNN` に更新する(旧 ADR の本文は書き換えない)。
6. 関連する要件・仕様([docs/requirements](../requirements/03-specification.md))から ADR へリンクする。
