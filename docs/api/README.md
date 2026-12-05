# API 仕様

面接練習アプリの HTTP/JSON API。Go Route Handlers(`app/api/**/route.go`)で実装する。
機械可読な正本は [`openapi.yaml`](openapi.yaml)(OpenAPI 3.1)。本書は読み物としての要約で、食い違ったら `openapi.yaml` を正とする。

- 元になる仕様: [03-specification.md §4](../requirements/03-specification.md)、画面との対応は §2
- 実装言語に依存させず、失敗時に別ランタイムへ退避できるよう HTTP 仕様で固定する(NF-10、[ADR-0002](../adr/0002-nextjs-with-go-route-handlers.md))
- 公開ドキュメント(Redoc): GitHub Pages(`main` へのマージで自動デプロイ。[下記](#ドキュメントの公開))

> ステータス: **全エンドポイント実装済み**(`internal/api`。ルーティングは Next.js(`app/api/**/route.go`)が担い、各 route.go が `api.Serve(w, r, (*api.Server).CreateSession)` のようにハンドラを直接渡す。Echo v5 はリクエストの Bind・Validate(go-playground/validator)とレスポンス出力にだけ使う)。フロントエンドは引き続き [MSW モック](#モック)でも開発できる。
>
> 実装時の補足(仕様に書かれていない点の判断):
>
> - 環境変数: `DATABASE_URL`(必須)、`GEMINI_API_KEY`(未設定でもプロフィール・スキル等は動く。セッション作成と評価生成は 502)、`GEMINI_LIVE_MODEL`(既定 `gemini-4-live`。公式 docs[2026-12-05 確認]で Live API 対応と記載されたモデル)、`GEMINI_EVAL_MODEL`(既定 `gemini-4-neon`。Live は非対応でテキスト・構造化出力のみ。ADR-0008 は proposed)。
> - 標準スキル(`hr-general` / `tech-interview` / `pressure`)は `internal/skill/standard` に同梱し、プロセスの最初のリクエストで DB に同期する(内容が変わると新バージョン)。自作スキルの作成・更新時は `body` をスキル定義([ADR-0014](../adr/0014-skill-definition-format.md))として検証し、違反は 400(メッセージは `body: ` で始まる)。
> - 文字起こしの保存は opt-in(仕様 §7)。設定はこのブラウザの localStorage(S-8)で、サーバーには持たない。`POST /api/sessions/{id}/transcript` は受け取った `turns` をそのまま保存するので、保存しないときはクライアントが `turns: []`(終了の記録だけ)を送る。
> - `DELETE /api/skills/{id}` は slug の全バージョンを削除する。いずれかのバージョンがセッションから参照されていれば 409。
> - エフェメラルトークン(`POST /api/sessions`): `uses: 1`。`newSessionExpireTime` は公式既定の 1 分、`expireTime` はスキルの想定時間 + 15 分(最低 30 分。公式既定 30 分を超える長いスキル用)。`fieldMask` で **model・声(`speechConfig`)・日本語・システムインストラクション・文字起こし設定をトークンに固定**し、`sessionResumption` / `contextWindowCompression` は固定しない(固定するとクライアントが再接続で `handle` を渡せないため。[ADR-0005](../adr/0005-live-api-connection-and-auth.md))。実 API での動作は**未検証**(キーが無い環境で実装)。
> - セッション作成時、選んだプロフィール項目を `sessions.profile_snapshot` に保存する(ADR-0012 の B3 案)。
> - 評価は各基準 5 点満点。スキル本文(JSON の `criteria`)に評価基準が無いと 422。
> - リクエストの未知のフィールドは 400(氏名・連絡先などを受け取らないため)。

## 共通事項

| 項目 | 内容 |
|---|---|
| ベース URL | 同一オリジン(`/api/...`)。ローカルは `http://localhost:3000` |
| 形式 | リクエスト・レスポンスとも `application/json`(204 は本文なし) |
| ID | UUID |
| 日時 | RFC 3339(UTC)。年月のみの項目(職歴の期間など)は `YYYY-MM` |
| 認証 | **未決定**(仕様 §9 Q1 / NF-13)。決まり次第 `securitySchemes` を追加する |
| ユーザー | 持たない(個人利用。[ADR-0009](../adr/0009-personal-use-scope.md)) |
| ログ | プロフィール・文字起こし本文などの個人情報をログに出さない(NF-9) |

### エラー形式

エラーはすべて次の形で返す。`message` は利用者に表示できる日本語で、個人情報や内部詳細を含めない。

```json
{ "code": "not_found", "message": "指定されたリソースが見つかりません。" }
```

| HTTP | `code` | 用途 |
|---|---|---|
| 400 | `invalid_request` | 形式不正・必須項目不足・検証エラー |
| 403 | `forbidden` | 標準スキルの変更・削除 |
| 404 | `not_found` | 対象が存在しない |
| 409 | `conflict` | 重複、終了済みセッションへの再保存、評価の二重生成、参照中スキルの削除 |
| 422 | `unprocessable` | 形式は正しいが処理できない(必要なプロフィール未入力、文字起こし無しの評価生成) |
| 502 | `upstream_error` | Gemini API(トークン発行・評価生成)の失敗 |
| 500 | `internal_error` | 予期しない内部エラー |

## エンドポイント一覧

| メソッド/パス | 用途 | 画面 | 成功 |
|---|---|---|---|
| `GET /api/health` | 稼働確認 | - | 200 |
| `POST /api/sessions` | セッション作成 + エフェメラルトークン発行 | S-5 | 201 |
| `GET /api/sessions` | 履歴一覧(新しい順、ページング) | S-1, S-7 | 200 |
| `GET /api/sessions/{id}` | 詳細(文字起こし・評価込み) | S-6, S-7 | 200 |
| `DELETE /api/sessions/{id}` | セッション削除 | S-7 | 204 |
| `POST /api/sessions/{id}/transcript` | 終了時の文字起こし保存 | S-5 | 200 |
| `POST /api/sessions/{id}/evaluation` | 評価生成(案 B) | S-6 | 201 |
| `GET /api/profile` | プロフィール取得(未入力は 404) | S-1, S-2 | 200 |
| `PUT /api/profile` | プロフィール作成・更新(全置換) | S-2 | 201 / 200 |
| `DELETE /api/profile` | プロフィール削除 | S-2 | 204 |
| `GET /api/skills` | スキル一覧(各 slug の最新版。`?kind=` で絞り込み) | S-3 | 200 |
| `POST /api/skills` | 自作スキル作成(複製もこれ) | S-4 | 201 |
| `GET /api/skills/{id}` | スキル取得 | S-3, S-4 | 200 |
| `PUT /api/skills/{id}` | 自作スキル更新(新バージョン追加) | S-4 | 200 |
| `DELETE /api/skills/{id}` | 自作スキル削除 | S-4 | 204 |
| `DELETE /api/data?confirm=delete-all` | 全データ削除 | S-8 | 204 |

> `DELETE /api/data` は仕様 §4.2 の表に無く、S-8「全データ削除」(F-10、NF-4)のために追加した。不要・別設計にするならレビューで指摘してほしい。

## セッションの流れ

[仕様 §3](../requirements/03-specification.md) のシーケンスと API の対応。

```mermaid
sequenceDiagram
  autonumber
  participant B as ブラウザ
  participant API as /api
  participant L as Gemini Live API

  B->>API: POST /api/sessions {skillId, profileScope}
  API-->>B: 201 {sessionId, token, model, expiresAt}
  B->>L: WSS 接続 (access_token=token)
  Note over B,L: 面接(音声は API を通らない)
  B->>API: POST /api/sessions/{id}/transcript {status, endedAt, turns}
  API-->>B: 200 Session(completed)
  B->>API: POST /api/sessions/{id}/evaluation
  API-->>B: 201 Evaluation
  B->>API: GET /api/sessions/{id}
  API-->>B: 200 SessionDetail
```

### `POST /api/sessions`

```json
// request
{ "skillId": "0b7b6a0e-...", "profileScope": ["workHistory", "target"] }
// 201
{ "sessionId": "c1d2e3f4-...", "token": "auth_tokens/...", "model": "gemini-4-live", "expiresAt": "2026-12-05T01:01:00Z" }
```

- `profileScope` は面接官 AI に渡すプロフィール項目(`workHistory` / `skills` / `education` / `target` / `selfPr`)。省略は全項目、空配列はプロフィールを使わない。
- システムインストラクション(スキル + プロフィールの合成結果)は**ブラウザに返さない**。トークン発行時にサーバー側で固定する([ADR-0005](../adr/0005-live-api-connection-and-auth.md))。
- `token` は 1 回限り(`uses: 1`)。`expiresAt` は新規接続の期限(既定は発行後 1 分)。
- スキルが必須とするプロフィール項目(例: 志望先)が未入力なら 422。
- `model` は未確定(ADR-0008)。クライアントは返却値を使い、ハードコードしない。

### `POST /api/sessions/{id}/transcript`

```json
{
  "status": "completed",
  "endedAt": "2026-12-05T02:00:00Z",
  "turns": [{ "seq": 0, "speaker": "interviewer", "text": "自己紹介をお願いします。", "spokenAt": "2026-12-05T01:00:05Z" }]
}
```

- `status` は `completed`(正常終了)か `aborted`(切断・エラー終了)。`active` のセッションにのみ使え、終了済みは 409。
- 文字起こしの保存は opt-in(仕様 §7.2)。保存しない設定のときは、クライアントが `turns: []` を送り、サーバーは `status` / `endedAt` だけを更新する(サーバーは設定を持たず、受け取った `turns` をそのまま保存する)。
- `seq` はセッション内で 0 始まり・一意。

### `POST /api/sessions/{id}/evaluation`

保存済みの文字起こしとスキルの評価基準から評価を生成する。文字起こしが無ければ 422、生成済みなら 409。
文字起こしを保存しない設定(opt-in)のセッションでは、本文の `turns`(メモリ上の文字起こし)から評価を作る(`turns` は保存しない。保存済みがあればそちらを使い、本文は無視する)。文字起こしは 20 万文字まで(422)。テキストモデルの一時的な失敗(429 / 5xx / 壊れた出力)はサーバーが 2 回まで再試行し、それでも失敗なら 502(クライアントは再試行できる)。出力は構造化出力(JSON Schema)で形を固定し、サーバーでも検証する。生成方法(案 B)は [ADR-0015](../adr/0015-evaluation-after-session.md)(proposed)で `method` に記録する。評価は本人の振り返り専用で共有機能は無い。

## スキルのバージョン

スキルは `(slug, version)` ごとに不変のレコードで、`id` もバージョンごとに別。

- `PUT /api/skills/{id}` は**新バージョンを追加**し、新しい `id` を持つ Skill を返す(元のバージョンはセッションの再現性のため残る)。
- 一覧は各 `slug` の最新バージョンのみ。セッションが持つ `skillId` は使用したバージョンを指す。
- 標準スキル(`kind: standard`)は読み取り専用で、更新・削除は 403。
- セッションから参照されているバージョンの削除は 409。
- `body` は JSON 文字列のスキル定義(スキーマは [ADR-0014](../adr/0014-skill-definition-format.md)、`openapi.yaml` の `SkillDefinition`)。作成・更新時にサーバーが検証する。

## 未確定事項(API に影響するもの)

| 項目 | 現状の置き方 | 参照 |
|---|---|---|
| 認証・アクセス制御 | 未定義。決まったら `securitySchemes` と 401 を追加 | 仕様 §9 Q1 |
| 評価生成方式 | 案 B(終了後に別呼び出し)を API 化。`method` で生成方法を記録 | 仕様 §9 Q3 |
| スキル本文の形式 | 文字列として扱う | 仕様 §6.3 |
| 録音(F-12) | API なし(採用が決まったら署名付き URL 発行 API を追加) | 仕様 §9 Q7 |
| Live API モデル名 | レスポンスの `model` で返す | ADR-0008 |
| プロフィールのスナップショット | `PUT /api/profile` の挙動のみ定義。セッションへのスナップショット方式は内部実装 | 仕様 §9 Q9、ADR-0012 |
| Go Route Handlers での実装可否 | HTTP 仕様のみ固定。動的ルート・POST の可否は実装時に確認 | 仕様 §4.1、ADR-0002 |

## OpenAPI の編集と検証

```bash
pnpm api:lint    # redocly lint(CI でも実行)
pnpm api:build   # dist-api/ に Redoc の HTML と openapi.yaml を生成して確認
```

ルールの設定は [`redocly.yaml`](../../redocly.yaml)。`security-defined` はアクセス制御が決まるまで無効にしている。
エンドポイントを変えたら、`openapi.yaml`・本書・[モック](#モック)(`mocks/handlers.ts` とテスト)を同じ PR で更新する。

## ドキュメントの公開

`main` で `docs/api/**` が変わると [`api-docs.yml`](../../.github/workflows/api-docs.yml) が lint → Redoc ビルド → GitHub Pages へデプロイする。
公開 URL: `https://o-ga09.github.io/interview-gemini-live/`(`openapi.yaml` は同ディレクトリ直下)。

初回のみ、リポジトリの Settings → Pages → Source を **GitHub Actions** に設定する。

> 注意: このリポジトリは public のため、Pages の API ドキュメントも誰でも閲覧できる。個人情報・秘密情報は仕様に書かないこと(例のデータはすべて架空)。

## モック

[MSW](https://mswjs.io/) で `openapi.yaml` に沿ったモックを提供する。状態はメモリ上で、書き込み系(作成・更新・削除)もそれらしく動く。

| ファイル | 内容 |
|---|---|
| `mocks/handlers.ts` | 全エンドポイントのハンドラ。`resetMockState()` で初期状態に戻す |
| `mocks/fixtures.ts` | 初期データ(標準スキル 2 件、プロフィール、完了済みセッション 1 件) |
| `mocks/node.ts` | Vitest / Node 用(`setupServer`) |
| `mocks/browser.ts` | ブラウザ用(`setupWorker`) |
| `mocks/handlers.test.ts` | ハンドラの動作テスト |

### テストで使う

```ts
import { server } from "@/mocks/node";
import { resetMockState } from "@/mocks/handlers";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => { server.resetHandlers(); resetMockState(); });
afterAll(() => server.close());
```

### ブラウザで使う

Service Worker のスクリプトは生成物のため未コミット。使うときに生成する。

```bash
pnpm exec msw init public --save   # public/mockServiceWorker.js を生成
```

```ts
// 開発時のみ。アプリ起動時に一度だけ呼ぶ
const { worker } = await import("@/mocks/browser");
await worker.start({ onUnhandledFrame: "bypass" });
```

アプリには組み込み済み。`NEXT_PUBLIC_API_MOCKING=enabled` で `next dev` を起動すると、`components/providers/api-mocking-provider.tsx` が上記のワーカーを起動し、`mocks/demo-data.ts` のデモデータ(スキル 4 件・セッション 4 件)を入れた状態で画面を操作できる。練習画面の Live API 接続も、このときは `mocks/live.ts` のスクリプト(面接官の発話を順に流す)に差し替わる。事前に上の `msw init` を実行しておくこと(`public/mockServiceWorker.js` は git 管理しない)。

### モックの注意

- 実装と同じ検証を再現しているわけではない(`openapi.yaml` の制約のうち、主要なものだけ)。実 API との差は契約テストで埋める想定で、現時点では未整備。
- `POST /api/sessions` のトークンはダミー(`auth_tokens/mock-...`)。Live API には接続できない。
