---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
consulted:
informed:
---

# 個人情報の保護・保存期間・削除手順と Profile スナップショットの方針案

## Context and Problem Statement

プロフィール・文字起こし・録音は個人情報となり得る([03-specification.md §7](../requirements/03-specification.md))。[§9 Q2](../requirements/03-specification.md)(個人情報列の暗号化、保存期間、削除手順)と Q9(Profile をセッションにスナップショットするか参照にするか)について、Issue #6 のスキーマ実装に必要な範囲で案を示す。暗号化・保存期間は Issue #44・#45 で扱う。

## Decision Drivers

* 個人利用([ADR-0009](0009-personal-use-scope.md))。脅威は主に「DB・バックアップ・ログからの漏えい」と「不要になったデータの残存」
* 最小化(§7.2)と、文字起こしは opt-in、ユーザーが個別/一括で削除できること
* 録音保存(F-12、Q7)はIssue #17 で扱う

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
* C2. 文字起こし・スナップショットに既定の保存日数を設け、期限後に削除(推奨 180 日。Issue #44)
* C3. 録音のみ `recordings.expires_at` で期限管理

## Decision Outcome(案)

> 2026-12-05 にオーナーが承認(accepted)。ただし下の未解決事項は残る。

* **スナップショット: B3 を提案**。理由: 評価・振り返りは「その時点のプロフィール」で行われたセッションを再現できる必要があり、参照のみ(B1)ではプロフィール編集で過去の評価の根拠が変わる。一方 B2 のみだと同一プロフィールの追跡ができない。スキーマは B3 を許す形で実装済み(`profile_id` は `ON DELETE SET NULL`、`profile_snapshot` は NULL 可)。**スナップショットを必須にするか、取る/取らないを選べるようにするかは未解決**(現状はアプリ層で決める)。副作用として、**プロフィールを削除してもスナップショットは残る**ため、全削除の手順にはセッション削除を含める必要がある。
* **削除手順(実装済みの範囲)**: `DeleteSession` はセッションと、文字起こし・評価・録音メタデータを `ON DELETE CASCADE` で削除する。`DeleteProfile` はプロフィールを削除する(スナップショットは残る)。R2 上の録音オブジェクトは DB の外なので**別途削除が必要**(`ListExpiredRecordings` で対象を列挙できる。実際の削除処理は録音採用時に実装)。「全データ削除」のエンドポイントと UI は、後に `DELETE /api/data?confirm=delete-all` と S-8 として実装された(下の追記を参照)。
* **暗号化: A2 を採用する(任意。鍵を設定したときだけ有効)**(Issue #45)。`profiles.*`・`transcript_turns.text`・`sessions.profile_snapshot` を AES-256-GCM で列暗号化する(`internal/store/crypt.go`)。鍵は環境変数 `DATA_ENCRYPTION_KEY`(base64 の 32 バイト)で、**未設定なら従来どおり平文(A1)**。暗号文は `enc:v1:<鍵 ID>:<base64>` の文字列で、text 列にはそのまま、jsonb 列には JSON 文字列として入るため**スキーマは変えない**。接頭辞の無い値は平文として読めるので、導入前のデータと共存できる。列の識別子を AAD にして、暗号文を別の列へ差し替えても復号できない。効果は DB・バックアップ・ログの漏えい時に本文が読まれないこと。鍵が同じ Vercel 環境にあるため、Vercel の環境変数まで漏れた場合は防げない。**暗号化した列は検索・集計できない**(現状、本文検索の機能は無いため影響なし)。**鍵を失うとデータは読めなくなる**ため、鍵のバックアップ手順を決めた(deploy.md §3.8)。鍵の更新は `DATA_ENCRYPTION_KEY_PREVIOUS`(復号専用)で旧鍵を残したまま `cmd/reencrypt` で入れ替える。
* **録音(Issue #17)**: 録音のメタデータ(`recordings`。1 セッション 1 件)は `expires_at` に保存期限(作成から `RETENTION_DAYS` 日後)を持ち、R2 のオブジェクトは録音の削除・セッションの削除・全データ削除・日次の定期削除でサーバーが削除する(R2 のライフサイクルルールを保険にする。deploy.md §5)。
* **保存期間: 180 日で確定し、期限切れを日次で自動削除する**(Issue #44)。日数は環境変数 `RETENTION_DAYS`(既定 180)。開始から保存日数を過ぎたセッションを、文字起こし・評価・プロフィールのスナップショット・録音メタデータごと削除する(Vercel Cron が `GET /api/internal/cleanup` を `CRON_SECRET` で認証して毎日呼ぶ)。プロフィール本体・自作スキルは対象外。録音は `expires_at` を必須列にしてあり、日数は録音を採用するとき(Issue #17)に揃える。
* **ログ**: 個人情報・本文をログ・エラーに出さない(NF-9)。`internal/db` は接続文字列を、`internal/store` は値をエラーに含めない。

> 追記(2026-12-05): ログは `internal/logging`(構造化ログ + 属性名の遮断 + 値の走査)に統一した。全データ削除(`DELETE /api/data`)は、プロフィール・自作スキル・セッション(文字起こし・評価・スナップショット・録音メタデータ)を 1 トランザクションで削除し、標準スキルを残す。テストで各テーブルが空になることを確認している。R2 の録音オブジェクトは消えず、DB の行を消す際に件数を警告ログに出す。Neon のバックアップ・PITR に削除済みデータが残る期間は確認済み(下の残作業)。本 ADR の決定内容は変更していない。

### 残作業(Issue で管理)

* 暗号化(A2): Issue #45 で実装済み。既存データの移行は `go run ./cmd/reencrypt`(deploy.md §3.8)。鍵を設定する(有効にする)のはオーナー作業
* 保存期間と自動削除: Issue #44 で実装済み。Neon の履歴ウィンドウ(Free 6 時間 / Launch 既定 1 日・最大 7 日 / Scale 既定 1 日・最大 30 日)の間は削除済みデータも復元可能で、保存期間より十分短いため追加対応はしない(確認済み。deploy.md §3.7)
* スナップショットは B3 を実装済み(プロフィールを選んでセッションを作ると保存する。選ばなければ NULL)

### Consequences

* Good, because スキーマが B3 を許し、方針が決まっても列追加なしで B1/B2 にも寄せられる
* Good, because セッション削除で関連データが一括で消える
* Bad, because スナップショットは個人情報の複製を増やす。バックアップにも残る可能性がある(Issue #44 で確認)

## More Information

* 関連: [ADR-0009](0009-personal-use-scope.md)、[ADR-0010](0010-infrastructure-vercel-marketplace-db-r2.md)、[ADR-0011](0011-neon-connection-and-migrations.md)、[仕様 §5, §7, §9 Q2/Q9](../requirements/03-specification.md)
