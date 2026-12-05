---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# Gemini API は Paid tier で運用し、利用量(時間)の上限は設定値として下地だけ用意する

## Context and Problem Statement

プロフィール・音声を Google(Gemini API)へ送るため、Free tier(データが製品改善に使われる)か Paid tier かを決める必要がある([仕様 §7](../requirements/03-specification.md)、[§9 Q10](../requirements/03-specification.md))。あわせて、API 料金は本人負担([ADR-0009](0009-personal-use-scope.md))なので、セッションごとの利用量の把握と、1 セッションの最大時間・月間上限のアラート(NF-8)が要る。**オーナー確認前であり、上限値は決めていない。**

## Decision Drivers

* 個人情報を外部へ送る。Gemini 4 Live の料金ページには「製品改善への利用」が Free tier では Yes、Paid tier では No と記載されている(出典は仕様 §7。保持期間など詳細な規約は**未確認**)
* 個人利用のため、運用負荷を小さくしたい。Vercel 上でサーバーは短い HTTP 処理だけで、音声は Vercel を通らない([ADR-0005](0005-live-api-connection-and-auth.md))ので、サーバーが測れるのはセッションの時間まで
* 上限値(分)は要望次第で、推測で決めない

## Considered Options

### Paid tier の扱い

* P1. Paid tier(請求先設定済みのプロジェクト)のキーだけを使う【提案】
* P2. Free tier も許容する(個人情報を含まない練習に限る)
* P3. 決めず、記述も置かない

### 利用量の把握

* U1. 既存のセッションの時刻(開始・終了)から時間を算出し、月ごとに集計する(DB の変更なし)【提案】
* U2. Live API の `usageMetadata`(トークン数)をブラウザから受け取り保存する
* U3. Google Cloud 側の請求アラート・クォータだけに頼る

### 上限

* L1. 環境変数で設定でき、未設定なら上限なし。月間は強制せずアラート、1 セッションは Live API トークンの有効期間で制限する【提案】
* L2. 月間上限を超えたらセッション作成を拒否する
* L3. 値を決めてコードに埋め込む

## Decision Outcome(案)

> 2026-12-05 にオーナーが承認(accepted)。ただし下の未解決事項は残る。
>
> **更新(2026-12-05)**: Gemini の認証が API キーから OIDC(Vertex AI + Workload Identity Federation)に変わり、エフェメラルトークンは使わない([ADR-0005](0005-live-api-connection-and-auth.md) の更新)。以下の「キー」は「Paid tier(請求先設定済み)の GCP プロジェクト」、「エフェメラルトークンの有効期間(`expireTime`)」は「Live プロキシの接続チケットの有効期間」と読み替える。チケットの期限は**再接続を拒むだけ**で、確立済みの WebSocket を打ち切るかは未実装(プロキシで強制する余地はある)。

* **P1 を提案**。理由: 個人情報を送るため、料金ページ上でデータの製品改善利用が No と記載されている Paid tier を前提にするのが安全側。コード側に tier を判別する手段はないため、**運用ルール(Paid tier のプロジェクトのキーを `GEMINI_API_KEY` に設定する)**としてデプロイ手順書と仕様に書く。実際のキーが Paid tier かの確認はオーナー作業。
* **U1 を提案**。`GET /api/usage?month=YYYY-MM` が、月(JST)に開始したセッションの時間(終了済みは開始〜終了、終了前は現在までをトークン有効期間で頭打ち)をセッションごと・月合計で返す。文字起こしやプロフィールは読まない。U2(トークン数)は、ブラウザが保存先 API へ送る必要があり、料金がトークンと分のどちらで課金されるかの確認も要るため見送り。実コストの換算(料金表は仕様 §8)は行わず、時間だけ扱う。U3 は併用を推奨(Google 側の請求アラートがコストの最終防衛線)。
* **L1 を提案**。環境変数(`SESSION_MAX_MINUTES` / `MONTHLY_LIMIT_MINUTES` / `MONTHLY_ALERT_RATIO`)で設定し、未設定なら上限なし。
  * 月間上限: `status`(`unlimited` / `ok` / `warning` / `exceeded`)を `GET /api/usage` が返し、セッション作成時にアラート比率以上なら警告ログ(`monthly usage alert`)を出す。超過してもセッション作成は拒否しない(L2 は、拒否する運用にするかが未決定のため見送り)。
  * 1 セッションの最大時間: エフェメラルトークンの有効期間(`expireTime`)を `min(既定 30 分, 最大時間)` にする。**`expireTime` が接続中のセッションを実際に打ち切るかは、API キーがなく未検証**(公式 docs の記載の再確認が必要)。打ち切らない場合は、ブラウザ側(S-5 の最大時間)での終了が必要。
  * 設定画面(S-8)の「1 回の練習の最大時間」「今月の利用時間の目安」はブラウザの localStorage に保存される値で、現状サーバーの上限とは連動しない。連動させる/サーバー設定を表示するかは未解決。

### 未解決事項(推測で確定しない)

* **1 セッションの最大時間・月間の利用時間上限の値**(仕様 §9 Q4、Q10)。設定値化しただけで、既定は未設定。画面の既定値(30 分・300 分)はデザイン上の仮置きで、決定値ではない
* `MONTHLY_ALERT_RATIO` の既定 0.8 は仮置き
* Paid tier 前提でよいか(P1 の承認)。Free tier を許容する場面があるか
* 月間上限超過時にセッション作成を拒否するか(L2)
* アラートの通知先(現状は Vercel のログへの警告のみ。メール・Slack 等への通知は未設計)
* `expireTime` による最大時間の強制の挙動(要検証)
* 料金(分課金かトークン課金か)に基づくコスト換算を行うか

### Consequences

* Good, because DB・画面を変えずに、時間の把握と上限の下地ができる。値が決まったら環境変数を設定するだけ
* Good, because 利用量の算出が本文を読まず、個人情報の取り扱いを増やさない
* Bad, because 実コスト(トークン・分課金)ではなくセッション時間による概算で、無音区間・再接続などは反映されない
* Bad, because 通知は警告ログだけで、見に行かないと気づけない

### Confirmation

* Go のテストで、時間の算出・月の境界(JST)・状態判定・トークン有効期間の制限・警告ログを検証する(実 DB)。
* 実際の Live API での `expireTime` の挙動は、オーナーが API キーで確認し、結果を本 ADR に追記する。

## More Information

* 関連: [ADR-0003](0003-gemini-live-api.md)、[ADR-0005](0005-live-api-connection-and-auth.md)、[ADR-0008](0008-model-selection.md)、[ADR-0009](0009-personal-use-scope.md)、[ADR-0012](0012-personal-data-retention-and-snapshot.md)、[仕様 §7, §9 Q4/Q10](../requirements/03-specification.md)、NF-8 / NF-9
