---
status: "proposed"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# Live API への接続はブラウザ直結 + エフェメラルトークンを推奨する

## Context and Problem Statement

Gemini Live API は WebSocket 接続である。ブラウザ・サーバーのどちらが接続し、どのように認証するか。長期 API キーをブラウザに渡さずに低遅延を保ちたい。

## Decision Drivers

* 長期 API キーをクライアントに露出させない
* 音声の低遅延
* システムインストラクション(スキル・プロフィール由来)をクライアントに渡したくない
* サーバー側での録音・ログ取得の要否
* Go Route Handlers で WebSocket/長時間接続が扱えるかが未確認([ADR-0002](0002-nextjs-with-go-route-handlers.md))

## Considered Options

* A. ブラウザ直結(client-to-server)+ エフェメラルトークン
* B. サーバープロキシ(server-to-server、ブラウザ⇔Go⇔Live API)
* C. 標準 API キーをブラウザに渡して直結

## Decision Outcome

Chosen option: "A. ブラウザ直結 + エフェメラルトークン", because 公式が本番のクライアント直結で推奨しており、低遅延かつサーバーでの音声中継が不要で、`liveConnectConstraints` でモデルと設定(システムインストラクション含む)をサーバー側で固定できるため。**状態は proposed**(オーナー未確認、サーバー側録音の要否と 初期実装での検証結果で確定)。

### 公式ドキュメントで確認できた事実

出典: <https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens>、<https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket>

* エフェメラルトークンは Live API 専用の短命トークン。バックエンドが `POST https://generativelanguage.googleapis.com/v1beta/auth_tokens`(`x-goog-api-key`)で発行し、クライアントへ渡す。
* 既定: 新規セッション開始は発行後 1 分以内(`newSessionExpireTime`)、メッセージ送信は 30 分(`expireTime`)。`uses: 1` で単一セッション用にできる。
* トークンを設定に固定(`liveConnectConstraints` / `bidiGenerateContentSetup`)でき、システムインストラクションをサーバー側に留めやすい。一部フィールドのみ固定することも可能。
* クライアントは v1beta の `…BidiGenerateContentConstrained?access_token={token}` に接続する。
* `expireTime` 内でも接続は約 10 分ごとに切れるため、`sessionResumption` で再接続する(同じトークンで可。ただし `uses: 1` でも再開は可能と記載)。
* 抽出されうる点は標準 API キーと同じだが、短命・制限可能なためリスクが小さい。

### 要確認

* Go から発行する方法: 公式 Go SDK に `auth_tokens` 相当があるか、REST を直接呼ぶか(docs には Python / JavaScript / REST の例のみ確認)。REST 直接呼びなら実装は容易。
* B 案を取る場合の Go Route Handlers の WebSocket 対応、および Vercel Functions の最大実行時間(WebSocket 接続は最大実行時間で閉じられる。[ADR-0010](0010-infrastructure-vercel-marketplace-db-r2.md))。Vercel ではブラウザ直結(案 A)が相性が良い。
* 個人利用([ADR-0009](0009-personal-use-scope.md))でも、公開 URL のトークン発行エンドポイントは課金に直結するため、最小限のアクセス制御(Vercel のデプロイ保護、Cloudflare Access、共有シークレット等)が必要。方式は未決定。
* トークンの再発行(再接続が 30 分を超えるケース)の設計。

### 実装結果(#10)

* Go(`internal/external/gemini/rest.go`)が REST で `POST /v1beta/auth_tokens` を直接呼ぶ(Go SDK は使わない)。`x-goog-api-key` はサーバーだけが持ち、応答・ログ・エラーに出さない。
* `uses: 1`、`newSessionExpireTime` は公式既定の 1 分、`expireTime` は **スキルの想定時間 + 15 分(最低 30 分)**。公式既定の 30 分だと、それより長いスキル(最大 180 分)で途中でメッセージが拒否されるため。再発行の API(`POST /api/sessions/{id}/token` 等)は作っていない(#11 で GoAway 再接続が `newSessionExpireTime` に阻まれないかを実機で確認してから判断する)。
* **`fieldMask` を指定する**。公式 REST の仕様では、`fieldMask` が空で `bidiGenerateContentSetup` があると setup 全体がトークンで固定され、クライアントの setup は無視される。そうすると再接続時に `sessionResumption.handle` を渡せない。そこで `model` / `generationConfig.responseModalities` / `generationConfig.speechConfig` / `systemInstruction.parts` / `inputAudioTranscription` / `outputAudioTranscription` だけを固定し、`sessionResumption` / `contextWindowCompression` はクライアントが指定する。マスクの形式は公式 JS SDK(`lockAdditionalFields: []` のとき)の生成結果に合わせた。
### 実装結果(#11: ブラウザ側)

* 接続先は `BidiGenerateContentConstrained?access_token=`。最初に `setup`(`model`・`sessionResumption`・`contextWindowCompression.slidingWindow`)だけを送り、`setupComplete` を待ってから音声を送る。システムインストラクション・声・文字起こし設定は送らない(トークンに固定済み)。
* 再接続: `sessionResumptionUpdate` の `newHandle`(`resumable: true` のものだけ)を保持。
  * **GoAway**: 受け取ったらハンドルで新しい接続を張り、`setupComplete` のあとに古い接続を閉じる(古い接続の応答は切り替えが済むまで受け取る)。
  * **予期しない切断**: 500ms〜8s のバックオフで最大 5 回再開を試し、尽きたら「接続エラー」(再試行ボタン + 「ここまでの記録を保存して終了」)。ハンドルがまだ無いまま切れたら再試行できないエラー。10 秒つながり続けたら試行回数を戻す。
* 音声: 入力は AudioWorklet で PCM 16bit 16kHz(100ms ごと)、出力は PCM 24kHz を AudioWorklet のキューで再生。割り込み(`interrupted`)で再生キューを空にする。「発話を遮る」はローカルの再生を止め、その発話の残りを捨てる。**サーバー側で生成を止める手段(activityStart など)は使っていない**(自動 VAD を前提)ため、遮ったあとは次にユーザーが話し始めるまで、サーバーは生成を続けうる。
* **未検証**: 実 API でのマスクの受理、再接続(`uses: 1` でも再開可・`newSessionExpireTime` の扱い)。「Confirmation」の (1)〜(4) は、API キーが無い環境のため実機では未確認で、モック(httptest)で送信内容を検証した範囲に留まる。

### Consequences

* Good, because 低遅延、サーバー帯域・実装が小さい、システムインストラクションを非公開にできる
* Good, because 長期 API キーはサーバーのみで保持
* Bad, because 音声がサーバーを通らず、サーバー側録音ができない(録音を採用する場合はクライアント側で録音し、署名付き URL で Cloudflare R2 へ直接アップロードする案)
* Bad, because トークンがブラウザで見えるため、濫用対策(発行のレート制限・ユーザー認証・`uses: 1`)が必要

### Confirmation

初期実装の中で、(1) Go からのトークン発行、(2) ブラウザ接続、(3) 10 分超の再接続、(4) 固定した設定を変更できないこと、を確認する。

## Pros and Cons of the Options

### A. ブラウザ直結 + エフェメラルトークン

* Good, because 公式推奨、低遅延
* Bad, because サーバー側録音ができない

### B. サーバープロキシ

* Good, because キー・プロンプト・音声をサーバーで管理できる
* Bad, because 遅延・帯域・実装コスト。Go Route Handlers での WebSocket 対応が未確認

### C. 標準 API キーを渡す

* Good, because 最も簡単
* Bad, because 長期キー漏洩のリスク。公式が本番では非推奨。**不採用**

## More Information

* 個人利用のためユーザー認証は設けない。トークン発行の濫用対策としてのアクセス制御は未決定([03-specification.md](../requirements/03-specification.md) §9 Q1)。
