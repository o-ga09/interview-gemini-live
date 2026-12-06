# 03. 仕様

要件([02-requirements.md](02-requirements.md))を、画面・フロー・データ・境界として具体化する。
推測せず保留していた点は、確定したものから順に更新している。外部仕様は 2026-12-03 時点の公式ドキュメントに基づく。

## 1. 全体アーキテクチャ(案)

デプロイ先は **Vercel**、永続化は **Neon(Postgres、Vercel Marketplace 経由)**(メタデータ・プロフィール・スキル・文字起こし・評価)と **Cloudflare R2**(録音などのオブジェクト。採用する場合)。個人利用前提([ADR-0010](../adr/0010-infrastructure-vercel-marketplace-db-r2.md)、[ADR-0009](../adr/0009-personal-use-scope.md))。

```mermaid
flowchart LR
  subgraph Browser["ブラウザ(React / assistant-ui)"]
    UI["チャット UI + 音声コントロール"]
    AW["AudioWorklet<br/>マイク PCM 16kHz / 再生 PCM 24kHz"]
  end

  subgraph VC["Vercel(Vercel Functions)"]
    subgraph Next["Next.js 16.5 (Turbopack)"]
      FE["App Router(画面)"]
      GO["Go Route Handlers (route.go)<br/>セッション作成 / トークン発行 / API"]
    end
  end

  GEMINI["Gemini Live API<br/>(WSS / BidiGenerateContent)"]
  GAUTH["Gemini API<br/>auth_tokens(REST)"]
  TEXT["Gemini テキストモデル<br/>(評価生成: gemini-4-neon 案)"]
  VDB[("Neon (Postgres)<br/>プロフィール・スキル・履歴")]
  R2[("Cloudflare R2<br/>録音(採用時のみ)")]

  UI -->|HTTPS JSON| GO
  FE --- UI
  GO -->|発行リクエスト 長期 API キー| GAUTH
  GAUTH -.->|短命トークン| GO
  GO -->|SQL| VDB
  GO -->|評価生成| TEXT
  GO -.->|署名付き URL| R2
  AW <-->|WSS 音声 / 文字起こし<br/>エフェメラルトークン| GEMINI
  UI -.->|録音アップロード 採用時| R2
```

- 音声ストリームは ブラウザ ⇔ **WebSocket プロキシ** ⇔ Vertex AI の Live API(案 B。2026-12-05 オーナー決定、[ADR-0005](../adr/0005-live-api-connection-and-auth.md) の更新)。ブラウザへは署名付きの接続チケットだけを返し、Google のトークンとシステムインストラクションはサーバー内に留める。
- Go Route Handler は WebSocket upgrade 非対応(Next.js 16.5 同梱の `route.go` ドキュメントで確認)のため、**プロキシだけ TypeScript の Route Handler**(`app/api/live`)で実装した。ストリーミング応答は `http.Flusher` で可能(§4.3)。
- Vercel 上での Go Route Handlers の動作は確認済み(オーナー)。
- **Vercel Functions の最大実行時間**(Hobby 300 秒 / Pro 800 秒、公式 docs の記載)。WebSocket は受け付けるが最大実行時間で切断される。プロキシ(案 B)を採ったため、切断を前提に再接続と `sessionResumption` で継続する(練習画面のクライアントに実装済み。実環境で確認済み)。

## 2. 画面

| ID | 画面 | 主な内容 |
|---|---|---|
| S-1 | ホーム | 新規練習の開始、最近のセッション、プロフィール未入力時の誘導 |
| S-2 | プロフィール | 経歴・志望先などの入力/編集/削除(F-4)。応募書類(PDF・テキスト)からの取り込み(F-11。読み取った内容はフォームに入るだけで、確認して保存する)。保存範囲の説明(§7) |
| S-3 | スキル選択 | 標準スキル/自作スキルの一覧、プレビュー(面接官タイプ、質問観点、評価基準、時間) |
| S-4 | スキル編集 | スキル定義の作成・複製・編集(F-8)。検証エラー表示 |
| S-5 | 練習(セッション) | assistant-ui のチャット表示(文字起こし)、マイク ON/OFF、割り込み、残り時間、終了ボタン、接続状態 |
| S-6 | 振り返り | 評価・フィードバック(F-9)、文字起こし、(採用時)録音再生 |
| S-7 | 履歴 | 過去セッション一覧、閲覧、削除(F-10) |
| S-8 | 設定・プライバシー | データ保存の同意状態、全データ削除(個人利用のため、アカウント管理画面は持たない) |

練習画面(S-5)の状態: `準備中 → 接続中 → 面接中 ⇄ 再接続中 → 終了処理中 → 完了` / `エラー`(`lib/practice-phase.ts`)。経過時間は「面接中」で一時停止していないときだけ進む。接続が切れて再開できなくても、それまでの文字起こしは「ここまでの記録を保存して終了」で残せる。

## 3. セッションの流れ

```mermaid
sequenceDiagram
  autonumber
  actor U as 本人
  participant B as ブラウザ (assistant-ui)
  participant G as Go Route Handler (Vercel)
  participant DB as Neon (Postgres)
  participant A as Gemini API (auth_tokens)
  participant L as Gemini Live API
  participant T as テキストモデル (評価生成)
  participant R as Cloudflare R2

  U->>B: スキル選択・開始
  B->>G: POST /api/sessions
  G->>DB: スキル・プロフィール取得
  G->>A: エフェメラルトークン発行(設定を固定)
  A-->>G: 短命トークン
  G-->>B: sessionId + token
  B->>L: WSS 接続 (access_token) + setup
  loop 面接中
    B->>L: マイク音声 PCM 16kHz
    L-->>B: 応答音声 PCM 24kHz + 文字起こし
  end
  Note over B,L: 約10分ごとに切断 → sessionResumption で再接続
  U->>B: 終了
  B->>G: POST transcript
  G->>DB: 文字起こし保存
  opt 録音を採用する場合
    B->>R: 署名付き URL で録音アップロード
  end
  G->>T: 文字起こし+評価基準で評価生成(案B)
  T-->>G: 評価
  G->>DB: 評価保存
  G-->>B: 評価表示(本人の振り返り用)
```

手順(文章):

1. S-3 でスキルを選び、S-1/S-2 のプロフィールが入力済みであることを確認。
2. ブラウザ → `POST /api/sessions`(個人利用の前提でも、Vercel の公開 URL だと誰でもトークンを発行でき API 料金が本人に課金されるため、最低限のアクセス制御が必要。方式は §9 Q1)(スキル ID、使用するプロフィール範囲)。
3. Go Route Handler がスキルとプロフィールから**システムインストラクションを組み立て**、Live API の `auth_tokens` でエフェメラルトークンを発行して返す(`uses: 1`、`liveConnectConstraints` でモデルと設定を固定し、システムインストラクションを**サーバー側に留める**ことが公式に可能)。
4. ブラウザがエフェメラルトークン(`access_token` クエリ)で `BidiGenerateContentConstrained` に WSS 接続し、最初に setup を送る。
5. マイク音声(PCM 16bit 16kHz)を送信、応答音声(PCM 24kHz)を再生。入出力の文字起こしを有効にし assistant-ui に反映。
6. 接続は約 10 分で切れるため、**セッション再開**(`sessionResumption`)と**コンテキスト圧縮**(`contextWindowCompression`)で継続。GoAway 通知を受けたら再接続。再開ハンドルは 2 時間有効。
7. ユーザーが終了、または時間切れで終了 → 文字起こしを Route Handler に送って保存(§5)。
8. 評価生成(S-6): **案A** 同一セッション内で最後に評価を話させる / **案B** 終了後に文字起こしを別のテキスト生成呼び出しへ渡す。構造化された評価結果が欲しいため案B を推奨(未確定、§9 Q3)。案B のテキストモデルには、オーナー指定の `gemini-4-neon`(テキスト出力のモデル)を充てる案([ADR-0008](../adr/0008-model-selection.md))。**案 B で実装済み**([ADR-0016](../adr/0016-evaluation-after-session.md)。2026-12-05 承認)。文字起こしを保存しない設定のときは、保存せずに評価の間だけメモリ上の文字起こしを渡す。評価は**本人の振り返り専用**で、共有機能は作らない。

異常系: マイク拒否、ネットワーク断(再接続→失敗時は文字起こしまでを保存して終了)、トークン期限切れ(新セッション開始は発行後 1 分以内、等の既定値は公式)。

## 4. API 境界

### 4.1 Go Route Handlers(Next.js 16.5)で確認できた仕様

出典: <https://nextjs.org/blog/next-16-5> の「Go Route Handlers」節。

- **experimental**。`next.config.ts` の `experimental.goRoutes: true` が必要。**Turbopack** 利用プロジェクトが前提。
- Go **1.24 以上**が必要。
- App Router の任意の位置に `route.go` を置く(TypeScript のルートと併存可)。Turbopack がネイティブ実行ファイルへコンパイルし、そのルートパスで配信する。開発中は編集で自動再コンパイル。
- ブログ記載の例: `package route`、`net/http` のシグネチャ `func GET(w http.ResponseWriter, r *http.Request)`。HTTP メソッド名の関数で定義するとみられるが、POST 等の他メソッド・動的ルート・環境変数の渡し方は実装で確認済み(`internal/api`。API は 1 つのキャッチオール `app/api/[[...path]]/route.go` にまとめ、ルート表で振り分ける。環境変数は Go から読む。[development.md](../development.md))。ストリーミングは可、WebSocket は非対応。Vercel 本番でも動作している(オーナー確認済み)。

### 4.2 提案 API(HTTP/JSON、Go 実装)

> 詳細な API 仕様は [docs/api/README.md](../api/README.md)(OpenAPI: [openapi.yaml](../api/openapi.yaml))。
>
> ルートの形はブログ例(`app/api/hello/route.go` → `/api/hello`)に倣う。実装ではキャッチオール 1 本に集約している([development.md](../development.md))。

| メソッド/パス | 用途 | 備考 |
|---|---|---|
| `POST /api/sessions` | セッション作成+エフェメラルトークン発行 | 返却: `sessionId`, `token`(`auth_tokens` の `name`), `model`, 有効期限 |
| `POST /api/sessions/{id}/transcript` | 終了時の文字起こし・メタデータ保存 | 保存の可否はプライバシー設定に従う |
| `POST /api/sessions/{id}/evaluation` | 評価生成(案B) | スキルの評価基準を使用 |
| `GET /api/sessions` / `GET,DELETE /api/sessions/{id}` | 履歴 | |
| `GET,PUT /api/profile` / `DELETE /api/profile` | プロフィール | |
| `POST /api/profile/import` | 応募書類からプロフィールの下書きを作る(F-11)。書類も結果も保存しない | Gemini(Vertex AI)へ書類を送る |
| `GET,POST /api/skills` / `GET,PUT,DELETE /api/skills/{id}` | スキル | 標準スキルは読み取り専用 |

認証は Auth.js の Google ログイン + 許可メールアドレス 1 件(§9 Q1、[ADR-0013](../adr/0013-google-login-single-owner.md))。`proxy.ts` が `/login`・`/api/auth/*`・`/api/health` 以外を保護し、未ログインの `/api/*` は 401 を返す。

### 4.3 Live API 接続の選択肢

| 案 | 概要 | 長所 | 短所 |
|---|---|---|---|
| A. ブラウザ直結 + エフェメラルトークン(**不採用**) | Go が `auth_tokens` で短命トークン発行、ブラウザが WSS 直結 | 低遅延、サーバーが音声を中継しない、公式推奨 | トークンはブラウザに露出(短命・使用回数・設定固定で緩和)。音声はサーバーを通らないため、サーバー側録音は不可 |
| B. サーバープロキシ(WSS 中継)(**採用**) | ブラウザ→Go→Live API | キー・プロンプト・音声を全てサーバー管理、サーバー側ログ/録音が可能 | 遅延と帯域・実装コスト増。Go Route Handler は WebSocket 非対応のため、プロキシだけ TypeScript の Route Handler で実装 |
| C. 標準 API キーをブラウザに渡す | | 簡単 | 公式が本番では非推奨。**不採用** |

**決定(2026-12-05、オーナー)**: 案 B。認証を API キーではなく OIDC(Workload Identity Federation + Vertex AI)にしたため、エフェメラルトークン(API キーで発行する機能)は使わない。経緯は [ADR-0005](../adr/0005-live-api-connection-and-auth.md)(更新を参照)。

参考(案 A を採らないため現行の実装には使わない)エフェメラルトークンの公式仕様(要点): 既定で新規セッション開始は発行後 1 分以内(`newSessionExpireTime`)、メッセージ送信は 30 分(`expireTime`)。`uses: 1` で単一セッション。トークンは Live API のみ有効。接続は v1beta エンドポイントの `BidiGenerateContentConstrained?access_token=...`。

## 5. データ

> 保存先: 構造化データは **Neon(Postgres)**、録音などのオブジェクトは **Cloudflare R2**(採用時のみ)。([ADR-0010](../adr/0010-infrastructure-vercel-marketplace-db-r2.md))。以下は論理モデル。物理スキーマは `internal/db/migrations/`([ADR-0011](../adr/0011-neon-connection-and-migrations.md))。個人利用のため `User` エンティティは持たない(単一利用者。複数ユーザー化は対象外)。

| エンティティ | 主な項目 |
|---|---|
| Profile | id, 職歴(会社・期間・役割・実績), スキル, 学歴, 志望先(企業・職種・求人要約), 自己 PR, 更新日時 |
| Skill | §6 のスキル定義(id, version, 種別=標準/自作, 本文, 更新日時) |
| Session | id, skillId+version, profile スナップショット(参照 `profile_id` と併用する `profile_snapshot`), 開始/終了, モデル名, ステータス |
| TranscriptTurn | sessionId, 話者(interviewer/candidate), テキスト, タイムスタンプ |
| Evaluation | sessionId, 基準別スコア/コメント, 総評, 生成方法 |
| Recording(採用時のみ) | sessionId, R2 のオブジェクトキー, 保存期限 |

DB は Neon(Postgres。ADR-0010)。文字起こし本文・プロフィールなど個人情報を含む列は、`DATA_ENCRYPTION_KEY` を設定すると AES-256-GCM でアプリ側暗号化する(Issue [#45](https://github.com/o-ga09/interview-gemini-live/issues/45)。未設定なら平文。§9 Q2)。保存期間は既定 180 日で、過ぎたセッションを日次で自動削除する(Issue [#44](https://github.com/o-ga09/interview-gemini-live/issues/44))。方針案は [ADR-0012](../adr/0012-personal-data-retention-and-snapshot.md)。

## 6. スキル機構

**スキル**=面接官 AI の振る舞いを定義する、差し替え可能なデータ単位。コードではなく**宣言的な定義(形式は JSON。ADR-0014)**として扱う。

### 6.1 スキルが定義するもの

| 区分 | 例 |
|---|---|
| メタ | 名前、説明、バージョン、言語 |
| 面接官ペルソナ | タイプ(人事/現場マネージャー/技術面接/圧迫気味)、口調、丁寧さ、性別・声(Live API の voice 選択) |
| 質問観点 | 見る観点(志望動機、実績の深掘り、論理性、チームワーク等)、質問数・順序方針、深掘りの強さ |
| 進行 | 想定時間、導入/本編/逆質問/クロージングの流れ |
| 評価基準 | 基準名・重み・採点ルーブリック、フィードバックの粒度 |
| 制約 | 禁止事項(差別につながる質問をしない等)、安全上のガード |
| 入力要求 | 必要なプロフィール項目(例: 志望先は必須) |

### 6.2 組み込み方法

- スキル本文+プロフィール → **システムインストラクションへ合成**(Go 側で実施、ブラウザには渡さない/トークン発行時に固定)。
- 合成テンプレートは固定部(安全・日本語・面接官としての振る舞い)とスキル部に分け、スキル部がガードを上書きできないようにする。固定部をスキル部の前後に置き、スキル由来の文字列は区切りタグで囲んでデータとして渡す(`internal/skill/compose.go`、ADR-0014)。
- 標準スキルはリポジトリ同梱(`internal/skill/standard`、読み取り専用)で、最初のリクエストで DB に同期する。内容が変わると新バージョンを追加する。自作スキルはユーザーデータとして保存。
- スキルにはバージョンを付け、セッションが使用したバージョンを記録する(再現性)。(`sessions.skill_id` が使用したバージョンの行を指す)

### 6.3 補足

- スキル形式(YAML/Markdown/JSON)と検証スキーマ。→ **JSON + サーバー側検証の案を実装済み**([ADR-0014](../adr/0014-skill-definition-format.md)。2026-12-05 承認)。
- 関数呼び出し(Live API の tool use)をスキルから使わせるか(例: タイマー、質問バンク)。初期は使わない。
- ユーザー作成スキル内のプロンプトインジェクション/不適切指示への対処。

## 7. プライバシー・個人情報・音声の扱い

> 方針。法令・規約面は専門家確認が必要。

### 7.1 取り扱うデータ

プロフィール(氏名・職歴・志望先等)、音声(マイク入力)、文字起こし、評価。いずれも**個人情報となり得る**。

### 7.2 方針案

| 項目 | 方針案 |
|---|---|
| 最小化 | プロフィールに氏名・連絡先・住所など面接練習に不要な項目は求めない。入力欄にもその旨を表示 |
| 外部送信 | プロフィール要約と音声(および、利用者が「応募書類から取り込む」で選んだ書類。F-11、保存しない)が Gemini API(Google)へ送信されることを、初回利用時と設定画面で明示する(個人利用のため同意管理ではなく通知) |
| 音声の保存 | **既定は保存しない**(Live プロキシは音声を中継するだけで保存しない)。S-8 の「練習音声を録音して保存する」をオンにした練習だけ、ブラウザ側で録音(あなたと面接官の音声を 1 本に混ぜる)し、終了後に署名付き URL で R2(非公開バケット)へ直接アップロードする(F-12、Issue #17)。保存期間は文字起こしと同じ(既定 180 日)で、期限後は自動で削除される。履歴の詳細で再生・削除できる |
| 文字起こし | 保存は opt-in(設定「文字起こしを保存する」、既定はオフ。S-8)。保存しない場合はセッション中のメモリのみ(評価の生成にだけ渡し、保存しない)。保存する場合もユーザーが個別/一括で削除可能。既定はオフ(ADR-0016) |
| プロフィール | Neon に保存。削除機能を提供 |
| ログ | 個人情報・音声・文字起こし本文をアプリログに出さない(NF-9)。構造化ログ(JSON)で、`internal/logging` が本文・プロフィール・トークンなどの属性を遮断し、メールアドレス・電話番号・API キー・認証情報入り URL などの値を伏せる。出すのはメソッド・パス・ステータス・所要時間・リクエスト ID と、利用量の数値だけ(ただし自由文に含まれる氏名などは検出できないため、本文をログに渡さないことが前提) |
| 保存期間 | セッション(文字起こし・評価・プロフィールのスナップショット)は開始から既定 180 日(`RETENTION_DAYS`)で、日次の定期削除(Vercel Cron → `GET /api/internal/cleanup`、`CRON_SECRET` で認証)が削除する。プロフィール本体・自作スキルは対象外。Neon の履歴ウィンドウ(Free 6 時間〜)の間は復元可能なデータが残る(deploy.md §3.7) |
| 全データ削除 | S-8 の「すべてのデータを削除」(`DELETE /api/data?confirm=delete-all`)で、プロフィール・自作スキル・セッション(文字起こし・評価・プロフィールのスナップショット・録音メタデータを含む)を 1 トランザクションで削除する。標準スキルは残す。**R2 上の録音オブジェクトは消えない**(録音採用時に R2 の削除を実装する。削除した録音の件数は警告ログに残る)。**Neon のバックアップ・PITR に残るかは未確認** |
| 利用者 | 本人のみ(個人利用)。他人のデータは扱わない |
| Google 側の取扱い | 公式の料金ページ上、Gemini 4 Live は「製品改善への利用(Used to improve our products)」が Free tier では **Yes**、Paid tier では **No** と記載。個人情報を送るため **Paid tier(請求先設定済みプロジェクト)のキーだけを `GEMINI_API_KEY` に設定する運用を提案**する([ADR-0015](../adr/0015-gemini-paid-tier-and-usage-limits.md)、オーナー確認前)。コードからキーの tier は判別できない。保持期間など詳細な規約は未確認 |
| 利用量・コスト | セッションごとの時間と月間の合計を `GET /api/usage` で把握できる(本文は読まない)。1 セッションの最大時間・月間上限は環境変数(`SESSION_MAX_MINUTES` / `MONTHLY_LIMIT_MINUTES`)で設定でき、推奨値は **30 分 / 300 分 / 警告比率 0.8**(未設定なら上限なし)。月間上限は超過を強制せず、状態(`status`)・S-8 の「今月の利用時間」・警告ログでアラートにする。詳細は [ADR-0015](../adr/0015-gemini-paid-tier-and-usage-limits.md) |

## 8. エラー・制限(Live API 由来)

- 音声のみセッションは圧縮なしで最大 15 分、音声+映像は 2 分。コンテキストウィンドウ圧縮で延長可。接続自体は約 10 分で終了し、セッション再開で継続(GoAway 通知あり)。映像は初期スコープ外。
- モデル名は更新が早い(公式の比較表に Gemini 4 Live / 3.8 Live / 3.1 Flash Live Preview / 2.5 Flash Live Preview が並ぶ)。
- **オーナー指定のモデル `gemini-4-neon`**: 公式ドキュメントに実在し、料金ページにも掲載(Free tier なし。入力 $3.00 / 出力 $15.00 per 1M tokens)。ただしモデルページで **出力は Text のみ・Audio generation 非対応・「Live API」は Not supported** と記載され、Live API の対象モデル一覧にも含まれない。**音声のリアルタイム対話モデルとしては使えない見込み**。音声対話には Live API 対応モデル(例: `gemini-4-live`。料金は音声入力 $3.00/1M tokens または $0.005/分、音声出力 $12.00/1M tokens または $0.018/分)が必要。詳細と提案は [ADR-0008](../adr/0008-model-selection.md)。
- 入出力の文字起こしは機能として提供されている。

## 9. 論点と対応状況

解消済み(オーナー回答): 対象は本人(主に転職面接)/日本語のみ/音声対話必須/個人利用/API 料金は本人負担/評価は本人の振り返りのみ。デプロイは Vercel、DB は Neon(Postgres、Vercel Marketplace)、オブジェクトは Cloudflare R2。PoC(#2、#3)は不要として初期実装に入る。

- Q1.(実装済み: Google ログイン + 許可メールアドレス 1 件。[ADR-0013](../adr/0013-google-login-single-owner.md))個人利用でも公開 URL になる以上、アクセス制御は必要か。**ユーザーアカウントは作らない**前提での最小構成。
- Q2.(対応済み: スキーマ・接続方式は実装済み [ADR-0011](../adr/0011-neon-connection-and-migrations.md)。全データ削除(`DELETE /api/data`)も実装済み。保存期間は 180 日・日次の自動削除で決定・実装済み(Issue #44)。個人情報列の暗号化は A2(AES-256-GCM、鍵は環境変数、任意)で決定・実装済み。[ADR-0012](../adr/0012-personal-data-retention-and-snapshot.md)、Issue #45)DB のスキーマ、個人情報列の暗号化、文字起こし・プロフィールの保存期間・削除手順。Neon の接続方法(Go ドライバ、プーリング)・プラン(Issue #6)。
- Q3.(案 B で実装済み・ADR-0016)評価生成は案A(同一セッション)か案B(別呼び出し)か。案B の場合、`gemini-4-neon`(テキスト出力)を使う提案でよいか。
- Q4.(Go の Vercel 本番での実行は確認済み。POST・動的ルート・環境変数・ストリーミングも実装で確認、WebSocket は Go 非対応のため TypeScript で実装。[ADR-0002](../adr/0002-nextjs-with-go-route-handlers.md))関数の最大実行時間・コールドスタートも確認済み(オーナー)。
- Q5.(解消: 案 B(サーバープロキシ)を 2026-12-05 にオーナーが決定し、実装済み。[ADR-0005](../adr/0005-live-api-connection-and-auth.md))サーバー側録音の要否は Q7 に従う。
- Q6.(形式は ADR-0014 で案を実装済み)スキルの記述形式、ツール呼び出し利用の可否。F-13 は共有ではなく**バックアップ・移行用のエクスポート/インポートとして実装済み**(`GET /api/skills/export`・`POST /api/skills/import`。自作スキルのみ、他者への共有機能は作らない)。
- Q7.(解消: 任意機能として実装済み。Issue #17)録音保存(F-12)を提供するか。**提供する**(S-8 の設定でオンにしたときだけ。既定はオフ)。保存期間は文字起こしと同じ(既定 180 日。`RETENTION_DAYS`)、R2 のバケットは**非公開**、アップロードと再生は**署名付き URL**(アップロード 30 分・再生 1 時間有効)で、音声はサーバーを経由しない。期限切れは日次の定期削除が R2 からも消し、R2 のライフサイクルルールを保険にする(deploy.md §5)。
- Q8. **Live API 対応モデルの確定**(オーナー指定の `gemini-4-neon` は Live API 非対応と記載。`gemini-4-live` 等への変更でよいか)。日本語品質は初期実装で評価。
- Q9.(B3 を実装済み: プロフィールを選んでセッションを作ると `sessions.profile_snapshot` に保存し、参照 `profile_id` も持つ。[ADR-0012](../adr/0012-personal-data-retention-and-snapshot.md))プロフィールをセッションに「スナップショット」するか、参照にするか。
- Q10.(対応済み: 上限は 30 分 / 月 300 分 / 警告比率 0.8 に決定し、S-8 で今月の利用時間と上限を表示する。超過は拒否せず警告のみ。[ADR-0015](../adr/0015-gemini-paid-tier-and-usage-limits.md))Gemini API は Paid tier 前提でよいか(Free tier はデータが製品改善に使われる)。月間コストの上限・アラートをどうするか(通知先は S-8 の表示と Vercel のログ。メール等の通知は行わない)。
