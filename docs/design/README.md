# デザイン方針

ベースは **TaviNikkiy Design System**(旅行記サービス向け)。本アプリは**カラースキーマのみ**を面接練習アプリ用に再定義し、それ以外は踏襲する。
新カラートークンは [color-tokens.md](color-tokens.md)。

## 1. 踏襲するもの(変更しない)

| 領域 | 内容 |
|---|---|
| タイポグラフィ | システムフォント(`ui-sans-serif, system-ui, ...`)、ウェイトは 400 / 700 の2種のみ。サイズは `0.70rem`〜`3.00rem` のスケール、見出し行間 1.3、本文 1.6。英字ラベル(eyebrow)は大文字+`tracking-wider` |
| 余白 | 4px 基準(`0.25rem`)。本文の最大幅 `48rem`(`max-w-3xl`) |
| 角丸 | カードは `1.5rem`〜`2rem`、ボタン/バッジ/スイッチは完全なピル(`9999px`)、入力は `0.65rem`〜`0.75rem`、アイコンコンテナは 32% のスクワークル |
| 影 | 色 `#001428`(青みの黒)の柔らかい影スケール(2xs〜3xl、popover、modal)。純黒の影は使わない |
| ガラス・光沢 | 浮遊するクローム(ナビ、コントロールバー、ポップオーバー)のみ `backdrop-blur` + 半透明。カード等に上端 1px の内側ハイライト(`shadow-gloss`) |
| モーション | スプリングイージング(バウンス)、既定遷移 `0.15s ease-in-out`、モーダル `fadeInUp 0.27s` 等。`prefers-reduced-motion` では最終状態へ |
| 押下スケール | ボタンは `:active` で `scale(0.95)`、`0.2s ease-out` |
| ボーダー | ボタン 1.5px、入力 1px |
| アイコン | Lucide(ライン)。アイコンコンテナのモチーフを踏襲 |
| z-index | sticky 5 / sidebar 25 / modal 50 / popover 60 / toast 70 / dropover 80 |

流用元の `tokens.json`(サイズ・影・z-index の数値)はリポジトリに含めない。値が必要な場合は TaviNikkiy Design System から参照する。

## 2. 変更するもの: カラースキーマのみ

| 流用元 | 本アプリ | 理由 |
|---|---|---|
| ライム `#c4e840` を主色(濃オリーブの文字) | **インディゴ `#3a56c8`**(白文字) | 面接練習にふさわしい落ち着きと信頼感。白文字で 6.3:1 |
| アクセント 4 色: ピンク/ティール/ラベンダー/ブルー | **コーラル/ティール/バイオレット/アンバー** | 主色が青系になるためブルーを外し、役割の違う4色に再定義 |
| ニュートラル(無彩色) | **わずかに青みのあるスレート** | 主色との調和 |
| 国タグ用色(ITALY 等) | 廃止 → 面接用ロール色 | 用途が異なる |
| iOS 固有トークン | 対象外(Web のみ) | モバイルアプリは予定なし |

配色の役割:

- **主色(Indigo)**: 主要 CTA(練習を始める)、選択状態、リンク、面接官側の発話の強調。
- **コーラル**: 振り返りの「改善ポイント」、録音中の強調補助(録音中の状態自体は危険色+文言で示す)。
- **ティール**: 「良かった点」、接続良好。
- **バイオレット**: スキル/面接官タイプのバッジ。
- **アンバー**: 注意(時間残りわずか等)、評価の中間帯。
- 状態色(danger/success)は色だけで伝えず、必ず文言またはアイコンを併用する。

## 3. 配色の原則

- 文字の**コントラスト 4.5:1 以上**(大きな文字は 3:1)。流用元には 4.5:1 を満たさない組み合わせが「そのまま」残されていたが、**本アプリでは満たさない組み合わせを作らない**。
- 入力欄などコントロールの境界は 3:1 以上(`main-500`)を使う。装飾の罫線は低コントラストでよい。
- 主色の上の文字は白(`primary-text`)。ダークテーマでは主色の淡色版を文字・アイコンに使う。
- ライト/ダークの両テーマを持つ。ダークはオーバーレイ的な黒ではなく紺寄りの暗色(`#0f1420`)。

## 4. 実装メモ(Tailwind)

- トークンは CSS カスタムプロパティ(`--color-*`)として定義し、Tailwind v4 の `@theme` から参照する想定(流用元と同様)。
- テーマ切替方式は `prefers-color-scheme` + `data-theme` による上書きで実装済み(§6。オーナー確認待ち)。
- assistant-ui のコンポーネントはこのトークンでスタイルを上書きする(Tailwind 前提)。

## 5. 未解決事項(決定待ち)

- Q1. **配色の具体値は私(ワーカー)の提案**であり、オーナーの確認待ち。インディゴ主色で良いか(他案: ティール主色、ネイビー主色)。
- Q2. アクセント4色の割り当て(コーラル/ティール/バイオレット/アンバー)で良いか。
- Q3. 流用元のエモジ使用(ブランドの声)を本アプリでも使うか。面接という文脈ではトーンを落とす案もある。
- Q4. ロゴ・アプリ名が未定のため、ワードマークは未作成。
- Q5. ダークテーマを初期リリースに含めるか。
- Q6. 流用元の「ミュート文字・プレースホルダが 4.5:1 未満」という仕様は踏襲せず、本案では 4.5:1 以上に引き上げた。この方針で良いか。

## 6. 実装(Issue #5)

- トークン: `app/tokens.css`(値は `--c-*` に集約し、Tailwind の `--color-*` が参照。差し替えは `--c-*` と `lib/color-tokens.ts` の更新のみ)。
- テーマ切替: OS 設定(`prefers-color-scheme`)に従い、`<html data-theme="light|dark">` で上書き可能(実装済み。オーナー確認後に確定)。
- コンポーネント: `components/ui/`(Button / Card / Input / Badge / Switch / Textarea / Select / Checkbox / Alert / Progress / Table / icons)。
- 画面設計(§7)から起こした部品(画面は含まない。画面側は部品を組み合わせるだけにする):
  - `components/common/`: Stack・Cluster・Grid(レイアウト)/ PageHeader / SectionCard / FormField / DescriptionList / ConfirmDialog / AppSidebar・SideNavItem
  - `components/features/skill/`: SkillCard / SkillStartCard / TopicList / CriteriaWeightList / CriteriaWeightEditor
  - `components/features/review/`: ScoreSummary / ScoreBadge / CriterionResult / TranscriptBubble
  - `components/features/session/`: SessionList・SessionListItem / SessionTable
  - `components/features/practice/`: PracticeSurface / PracticeHeader / PhasePill / InterviewerStage / SelfViewTile / TranscriptPanel / PracticeControls / MicCheckRow / MicLevelMeter / ProfileShareFieldset
  - 判定・変換ロジックは `lib/`(`skill.ts` 重み合計 / `score.ts` 点数表示 / `practice.ts` マイクレベル・読み上げ時間)に切り出し、Vitest でテスト。
- 練習画面(S-5)は常にダーク。`<PracticeSurface>`(`data-theme="dark"`)の範囲だけトークンがダーク値に切り替わるよう、`tokens.css` のダーク定義は `:root` 限定にしていない。
- 画面設計に合わせ、Button の md を 44px・Input を 44px に変更し、Button に `danger` / `danger-outline` / `xl`、Badge に `success` / `danger` を追加した。
- コントラストは `lib/contrast.test.ts`(Vitest)で light/dark 両方を検証。

## 7. 画面デザインの正本(SSOT)

画面デザインの正本は Claude Artifact「模擬面接アプリ 画面設計」。`design.pen`(Pencil)は使わない。

- リンク: <https://claude.ai/artifact/2zwmB3qmkSqpfaDSjNuL5z>
- 状態: 画面設計は 2026-12-05 に確定(S-1〜S-8 の全8画面)。以降の変更は Artifact を先に更新する。
- 構成: 上段に全画面を遷移できる操作用ボード、下段に画面別のレイアウト確認用ボード(練習画面は「準備中」「面接中」の2枚)。
- 色・文字: [color-tokens.md](color-tokens.md) の値に従う。
- 実装との食い違い: Artifact を優先し、コード側を合わせる([.claude/rules/screen-implementation.md](../../.claude/rules/screen-implementation.md))。

| ID | 画面 | ボード |
|---|---|---|
| S-1 | ホーム | S-1 ホーム |
| S-2 | プロフィール | S-2 プロフィール |
| S-3 | スキル選択 | S-3 スキル選択 |
| S-4 | スキル編集 | S-4 スキル編集 |
| S-5 | 練習(セッション) | S-5 練習(準備中)/ S-5 練習(面接中) |
| S-6 | 振り返り | S-6 振り返り |
| S-7 | 履歴 | S-7 履歴 |
| S-8 | 設定・プライバシー | S-8 設定・プライバシー |

### 実装メモ(S-1〜S-8)

- ルート: `/`(S-1)、`/profile`、`/skills`、`/skills/new`・`/skills/[id]/edit`(S-4)、`/practice/[skillId]`(S-5。サイドバー無しの暗い画面)、`/history`、`/history/[id]`(S-6)、`/settings`。
- スキルの質問観点・評価基準・進行時間などは、API の `Skill.body` に JSON で保存する(形式は [ADR-0014](../adr/0014-skill-definition-format.md)(proposed)で実装済み。`lib/skill-definition.ts`)。
- API の状態は TanStack Query で管理(`components/providers/query-provider.tsx`)。取得は `hooks/use-*.ts` の `useQuery`、キーは `hooks/query-keys.ts`。保存・削除は `useMutation` で行い、成功時にキャッシュを更新・無効化する(30 秒は新鮮とみなし、画面を往復しても取り直さない)。
- 設定(S-8)の保存は `localStorage`(サーバーには持たない)。
- 履歴の総合点は各セッションの詳細を取りに行って求めている(N+1)。一覧 API が評価の要約を返すようになったら置き換える。
- Live API への実接続は未実装(`lib/live/live-client.ts` がモックと切り替える境界)。
