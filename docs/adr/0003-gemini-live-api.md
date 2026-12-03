---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
consulted:
informed:
---

# リアルタイム音声対話に Gemini Live API を使用する

## Context and Problem Statement

AI 面接官と低遅延で音声対話し、割り込みや文字起こしにも対応する基盤が必要。何を使うか。オーナーから Gemini Live API の指定がある。

## Decision Drivers

* オーナー指定(Gemini Live API)
* 低遅延の双方向音声、割り込み(barge-in)、入出力の文字起こし
* 日本語での面接対話の品質
* セッション時間制限への対処手段があること

## Considered Options

* Gemini Live API
* 音声認識(STT)+ テキスト LLM + 音声合成(TTS)の組み合わせ
* 他社のリアルタイム音声 API

## Decision Outcome

Chosen option: "Gemini Live API", because オーナー指定であり、公式ドキュメント上、割り込み・音声文字起こし・セッション再開/コンテキスト圧縮などの機能が一つの API で提供されるため。

### 公式ドキュメントで確認できた事実

出典: <https://ai.google.dev/gemini-api/docs/live-api> ほか(2026-12-03 確認)。なお <https://gemini.google/overview/gemini-live/> は製品(アプリ)の概要で、API 仕様ではない。

* プロトコルはステートフルな WebSocket(WSS)。入力は 16bit PCM 16kHz、出力は 16bit PCM 24kHz。
* 割り込み、音声文字起こし(入出力)、70 言語対応、ツール使用、思考(thinking)設定を提供。
* 接続方式は server-to-server と client-to-server。client-to-server では本番ではエフェメラルトークンを推奨。
* 音声のみセッションは圧縮なしで 15 分(音声+映像 2 分)。接続は約 10 分で終了し、セッション再開(ハンドルは最後の終了から 2 時間有効)とコンテキストウィンドウ圧縮で継続できる。

### 要確認

* **採用モデル**: 公式の比較表には複数のモデル(Gemini 4 Live、3.8 Live、3.1 Flash Live Preview、2.5 Flash Live Preview 等)が並び、更新が早い。GA/Preview の別、日本語品質、料金を確認して固定する。
* **料金・無料枠・データ利用条件**(学習利用の有無、保持期間)。
* 日本語での面接対話の実用品質(PoC で評価)。

### Consequences

* Good, because 音声対話の主要機能が揃い、実装量を抑えられる
* Bad, because 外部サービスに依存し、音声・プロフィールが Google に送信される(同意取得が必要。[03-specification.md](../requirements/03-specification.md) §7)
* Bad, because モデル・仕様の変化が早く、追従コストがある

### Confirmation

PoC で、日本語での面接シナリオ、割り込み、10 分超の継続(セッション再開)を確認する。

## Pros and Cons of the Options

### Gemini Live API

* Good, because 単一 API でネイティブ音声対話、低遅延
* Bad, because Preview モデルの変更・制限リスク

### STT + LLM + TTS

* Good, because 各部品を差し替えやすい
* Bad, because 遅延が積み上がり、割り込み制御を自前で実装する必要がある

### 他社のリアルタイム音声 API

* Neutral, because 本調査では比較していない。オーナー指定のため検討対象外

## More Information

* 接続方式と認証の選択は [ADR-0005](0005-live-api-connection-and-auth.md)。
