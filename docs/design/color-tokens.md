# カラートークン(light / dark)

TaviNikkiy Design System のトークン**名・構造を踏襲**し、**値だけ**を面接練習アプリ用に再定義した提案値(オーナー確認待ち。[README §5](README.md))。
コントラスト比は WCAG の相対輝度式で算出(小数第1位で切り捨てず四捨五入)。値は `#rrggbb`、単一値は light/dark 共通。

## 1. ニュートラル(スレート)

「dark」ではスケールが反転する(900 が最も明るい)点は流用元と同じ。

| トークン | light | dark | 用途 / コントラスト |
|---|---|---|---|
| `color-main-bg` | `#ffffff` | `#0f1420` | ページ背景。`main-body` は 17.8:1 / 16.7:1 |
| `color-sheet-bg` | `#ffffff` | `#181e2d` | シート・ポップオーバー・モーダルの地 |
| `color-main-body` | `#14181f` | `#f1f4fa` | 本文・見出し |
| `color-main-body-lighter` | `#475066` | `#c5ccdc` | 副次本文。8.1:1 / 11.4:1 |
| `color-placeholder` | `#6b7489` | `#8590a8` | プレースホルダ。4.7:1 / 5.7:1(流用元は 2.3:1 だったが引き上げ) |
| `color-main-25` | `#fafbfd` | `#141a28` | 最淡の面 |
| `color-main-50` | `#f6f8fb` | `#181e2d` | 交互セクション・カードの地(`color-section-alt` は `#f6f8fb` / `#141a28`) |
| `color-main-75` | `#f1f4f8` | `#1c2333` | 淡い塗り |
| `color-main-100` | `#eaeef4` | `#222a3d` | small ボタン塗り・区切り。文字は `main-900`(12.6:1 light) |
| `color-main-150` | `#e2e7ef` | `#283148` | 行間のヘアライン(装飾) |
| `color-main-200` | `#d8deea` | `#2f3a52` | 装飾罫線 |
| `color-main-300` | `#c4ccdb` | `#3b4763` | secondary ボタン枠、スイッチ OFF(装飾) |
| `color-main-400` | `#a9b3c6` | `#506080` | secondary ホバー枠(装飾) |
| `color-main-500` | `#8892a8` | `#7684a6` | **入力欄・コントロール境界**。3.1:1 / 4.9:1(`main-bg` 上。dark の `sheet-bg` 上は 4.5:1)(流用元の低コントラスト境界を改善)。light では文字は大きい文字のみ |
| `color-main-550` | `#77819a` | `#8392b3` | 中間。3.9:1 / 5.9:1 |
| `color-main-600` | `#5b647a` | `#9aa6c2` | ミュート文字。5.9:1 / 7.5:1 |
| `color-main-700` | `#475066` | `#b4bdd4` | 静かな文字。8.1:1 / 9.8:1 |
| `color-main-800` | `#333b50` | `#cdd4e6` | 強い副次文字。`main-100` 上 9.6:1 |
| `color-main-900` | `#222839` | `#e6eaf5` | `main-100` 上 12.6:1 / 11.9:1 |

## 2. 主色(Indigo)

流用元のライム(明るい地+濃色文字)から、**中〜濃色の地+白文字**へ反転。

| トークン | light | dark | 用途 / コントラスト |
|---|---|---|---|
| `color-primary` | `#3a56c8` | 同左 | CTA 塗り。白文字 6.3:1 |
| `color-primary-dark` | `#2f47a8` | 同左 | ホバー塗り。白文字 8.1:1 |
| `color-primary-darker` | `#263a8a` | 同左 | 押下・濃いセクション。白文字 10.2:1 |
| `color-primary-lighter` | `#4b66d9` | 同左 | グラデ端・ダークの淡色。白文字 5.0:1 |
| `color-primary-text` | `#ffffff` | 同左 | 主色塗りの上の文字(必ず白) |
| `color-primary-ink`(新規) | `#263a8a` | `#a9b8f5` | 主色の**文字/アイコン**(淡い地の上)。10.2:1(白上) / 9.5:1(`main-bg` dark 上) |
| `color-primary-bg` | `#eef1fc` | `#1b2447` | 淡い主色面。文字は `main-body`(15.8:1 / 13.7:1) |
| `color-primary-bg-darker` | `#dde4fa` | `#26336a` | 面のグラデ端。`main-body` 14.0:1 / 10.8:1 |

## 3. アクセント 4 色

各色: 装飾用の彩色(`*`)、淡い地(`*-bg`)、その地の上の文字用(`*-dark`)。`*` の上の文字は `main-body` 相当の濃色(下表)。彩色そのものを文字色にしない。

| 色 | `*`(両テーマ共通) | `*-dark`(文字) light / dark | `*-bg` light / dark | 確認 |
|---|---|---|---|---|
| coral | `#f07a62` | `#b4432f` / `#ff8f7a` | `#fdeeea` / `#3a1f1a` | `*` 上の `#14181f` 6.5:1。`-dark` on `-bg` 4.9:1 / 6.8:1 |
| teal | `#2fb5a5` | `#0f766e` / `#4fd1c1` | `#e3f6f3` / `#10302d` | `*` 上の `#14181f` 7.0:1。4.9:1 / 7.6:1 |
| violet | `#8f7fe0` | `#5b4bb5` / `#b3a6f2` | `#f0edfc` / `#2a2640` | `*` 上の `#14181f` 5.3:1(白は 3.3:1 で不可)。5.8:1 / 6.7:1 |
| amber | `#f2b84b` | `#8a5a00` / `#f2c14e` | `#fff6df` / `#3a2c0c` | `*` 上の `#14181f` 9.9:1。5.5:1 / 8.1:1 |

## 4. セマンティック

| トークン | light | dark | 用途 / コントラスト |
|---|---|---|---|
| `color-link-text` | `#2f47a8` | `#a9b8f5` | リンク。8.1:1 / 9.5:1(流用元は 4.1:1 だった) |
| `color-danger` | `#b3261e` | `#ff8a80` | エラー・録音中表示。6.5:1(白上)/ 8.1:1 |
| `color-danger-bg` | `#fdecec` | `#3a1a1c` | エラー面。`danger` 文字 5.7:1 / 6.8:1 |
| `color-success` | `#1b7a3a` | `#6fd08c` | 成功。5.4:1(白上)/ 9.7:1 |
| `color-success-bg` | `#e8f6ec` | `#12301c` | 成功面。`success` 文字 4.8:1 / 7.6:1 |

danger / success は色だけで区別せず、必ず文言またはアイコンを併用する。警告は `amber` 系を使う。

## 5. セクション・ガラス

| トークン | light | dark | 用途 |
|---|---|---|---|
| `color-section-alt` | `#f6f8fb` | `#141a28` | 交互セクション |
| `color-section-primary` | `#eef1fc` | `#1b2447` | 特徴・強調セクション(文字 `main-body`) |
| `color-section-cta` | `#263a8a` | `#263a8a` | 終端 CTA・フッター(文字 `#ffffff` 10.2:1) |
| `glass-bar-bg` | `rgba(246,248,251,0.55)` | `rgba(24,30,45,0.55)` | 浮遊コントロールバー(背後にコンテンツがある場合のみ。ブラー併用) |
| `glass-edge-highlight` | `rgba(255,255,255,0.25)` | `rgba(255,255,255,0.12)` | ガラスの内縁 1px |
| `switch-active-track` | `rgba(58,86,200,0.7)` | 同左 | スイッチ ON |
| `tab-selection-fill` | `rgba(58,86,200,0.9)` | 同左 | 選択カプセル(文字は `primary-text`) |

> ガラス上の文字コントラストは背後の内容で変わるため、固定の比は保証しない(要検証)。

## 6. 面接アプリ固有の割り当て(ロール)

| 用途 | 背景 | 文字 |
|---|---|---|
| 面接官の発話(吹き出し) | `primary-bg` | `main-body` |
| 自分の発話(吹き出し) | `primary` | `primary-text` |
| 録音中/マイク ON 表示 | `danger-bg` + `danger` のドット | 文言「録音中」/「マイク ON」を併記 |
| 良かった点 / 改善点バッジ | `teal-bg` / `coral-bg` | `teal-dark` / `coral-dark` |
| スキル・面接官タイプのバッジ | `violet-bg` | `violet-dark` |
| 残り時間わずか | `amber-bg` | `amber-dark` |

## 7. CSS 例(参考・ライト/ダーク)

```css
:root {
  --color-main-bg: #ffffff;       --color-main-body: #14181f;
  --color-primary: #3a56c8;       --color-primary-text: #ffffff;
  --color-primary-bg: #eef1fc;    --color-primary-ink: #263a8a;
}
@media (prefers-color-scheme: dark) {
  :root {
    --color-main-bg: #0f1420;     --color-main-body: #f1f4fa;
    --color-primary-bg: #1b2447;  --color-primary-ink: #a9b8f5;
  }
}
```

切替方式(`prefers-color-scheme` / `data-theme` / 両対応)は要確認。

## 8. 未解決事項

- Q1. 主色インディゴ案の確認(他案: ティール主色 / ネイビー主色)。
- Q2. アクセント4色の割り当てと、流用元の「ブルー」を外したことの可否。
- Q3. 流用元の低コントラスト仕様(プレースホルダ 2.3:1、リンク 4.1:1 等)を引き上げた点の可否。
- Q4. `color-primary-ink` を新規追加した点(流用元の `brand-tint` に相当)。
- Q5. ガラス面上の文字色の運用ルール。
