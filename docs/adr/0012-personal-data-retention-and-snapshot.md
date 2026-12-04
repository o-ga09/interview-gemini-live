---
status: "proposed"
date: 2026-12-04
decision-makers: o-ga09
consulted:
informed:
---

# 個人情報の保護・保存期間・削除手順と Profile スナップショットの方針案

## Context and Problem Statement

プロフィール・文字起こし・録音は個人情報となり得る([03-specification.md §7](../requirements/03-specification.md))。[§9 Q2](../requirements/03-specification.md)(個人情報列の暗号化、保存期間、削除手順)と Q9(Profile をセッションにスナップショットするか参照にするか)は未決定。Issue #6 のスキーマ実装に必要な範囲で案を示す。**オーナー確認前であり、決めきれないことは未解決として残す。**

## Decision Drivers

* 個人利用([ADR-0009](0009-personal-use-scope.md))。脅威は主に「DB・バックアップ・ログからの漏えい」と「不要になったデータの残存」
* 最小化(§7.2)と、文字起こしは opt-in、ユーザーが個別/一括で削除できること
* 録音保存(F-12、Q7)は採用未決定

## Considered Options

### A. 個人情報列の暗号化

* A1. 暗号化しない(Neon のストレージ側の保護と最小化・アクセス制御に頼る)
* A2. アプリ側で列暗号化(AES-256-GCM 等、鍵は Vercel の環境変数)。対象は `profiles.*`、`transcript_turns.text`、`sessions.profile_snapshot`
* A3. DB 側(pgcrypto)で暗号化

### B. Profile スナップショット(Q9)

* B1. 参照のみ(`sessions.profile_id`)
* B2. スナップショットのみ(`sessions.profile_snapshot`)
* B3. 両方(参照 + スナップショット)

### C. 保存期間

* C1. 期限なし(ユーザーが手動削除するまで)
* C2. 文字起こし・スナップショットに既定の保存日数を設け、期限後に削除(日数は未決定)
* C3. 録音のみ `recordings.expires_at` で期限管理

## Decision Outcome(案)

> すべて `proposed`。オーナーの決定を待つ。

* **スナップショット: B3 を提案**。理由: 評価・振り返りは「その時点のプロフィール」で行われたセッションを再現できる必要があり、参照のみ(B1)ではプロフィール編集で過去の評価の根拠が変わる。一方 B2 のみだと同一プロフィールの追跡ができない。スキーマは B3 を許す形で実装済み(`profile_id` は `ON DELETE SET NULL`、`profile_snapshot` は NULL 可)。**スナップショットを必須にするか、取る/取らないを選べるようにするかは未解決**(現状はアプリ層で決める)。副作用として、**プロフィールを削除してもスナップショットは残る**ため、全削除の手順にはセッション削除を含める必要がある。
* **削除手順(実装済みの範囲)**: `DeleteSession` はセッションと、文字起こし・評価・録音メタデータを `ON DELETE CASCADE` で削除する。`DeleteProfile` はプロフィールを削除する(スナップショットは残る)。R2 上の録音オブジェクトは DB の外なので**別途削除が必要**(`ListExpiredRecordings` で対象を列挙できる。実際の削除処理は録音採用時に実装)。「全データ削除」のエンドポイントと UI は未実装。
* **暗号化: A1 を初期案、A2 は将来の選択肢**。A2 は DB 漏えい時の被害を減らすが、鍵が同じ Vercel 環境にあるため防げる脅威が限られ、鍵を失うとデータも失い、列を検索・集計できなくなる。個人利用・最小化方針のもとでは A1 + 最小化で開始し、リスク評価(オーナー判断)で A2 に進むのが妥当と考えるが、**暗号化の要否は未解決**。Neon のストレージの保存時暗号化やバックアップの扱いは公式 docs で**未確認**(要確認)。
* **保存期間: 案なしで未解決**。文字起こしの既定日数(例: 数十日〜無期限)はオーナーの要望によるため数値を提案しない。録音は `expires_at` を必須列にしてあり、保存期間の数値は録音採用時(Q7)に決める。期限切れデータの定期削除(Vercel Cron 等)は、実行方式を未確認のため未設計。
* **ログ**: 個人情報・本文をログ・エラーに出さない(NF-9)。`internal/db` は接続文字列を、`internal/store` は値をエラーに含めない。

### 未解決事項

* 暗号化(A1 / A2)の最終決定と鍵管理
* 文字起こし・スナップショットの保存期間と自動削除の方式
* スナップショットを必須にするか(B3 の運用)
* Neon の保存時暗号化・バックアップ/PITR の保持期間(バックアップにも削除済みデータが残る点を含む)
* 全データ削除の UI/API

### Consequences

* Good, because スキーマが B3 を許し、方針が決まっても列追加なしで B1/B2 にも寄せられる
* Good, because セッション削除で関連データが一括で消える
* Bad, because スナップショットは個人情報の複製を増やす。バックアップにも残る可能性がある(未確認)

## More Information

* 関連: [ADR-0009](0009-personal-use-scope.md)、[ADR-0010](0010-infrastructure-vercel-marketplace-db-r2.md)、[ADR-0011](0011-neon-connection-and-migrations.md)、[仕様 §5, §7, §9 Q2/Q9](../requirements/03-specification.md)
