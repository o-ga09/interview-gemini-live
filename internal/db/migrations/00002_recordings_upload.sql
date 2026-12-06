-- +migrate Up
-- 録音保存(F-12、仕様 §9 Q7)。ブラウザが署名付き URL で R2 へ直接アップロードし、完了を知らせたものだけを再生できる。
-- 後方互換: 追加する列は NULL 可または既定値あり。1 セッションにつき録音は 1 件。
ALTER TABLE recordings ADD COLUMN content_type text NOT NULL DEFAULT 'audio/webm';
ALTER TABLE recordings ADD COLUMN uploaded_at timestamptz;
CREATE UNIQUE INDEX recordings_session_id_key ON recordings (session_id);

-- +migrate Down
DROP INDEX recordings_session_id_key;
ALTER TABLE recordings DROP COLUMN uploaded_at;
ALTER TABLE recordings DROP COLUMN content_type;
