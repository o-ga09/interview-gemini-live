-- +migrate Up
-- 論理モデル: docs/requirements/03-specification.md §5。個人利用のため users テーブルは持たない(ADR-0009)。
-- ID は gen_random_uuid()(Postgres 13 以降の組み込み関数)。

CREATE TABLE profiles (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    work_history jsonb NOT NULL DEFAULT '[]',   -- 会社・期間・役割・実績
    skills       jsonb NOT NULL DEFAULT '[]',
    education    jsonb NOT NULL DEFAULT '[]',
    target       jsonb NOT NULL DEFAULT '{}',   -- 志望先(企業・職種・求人要約)
    self_pr      text  NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

-- スキルは (slug, version) ごとに 1 行の不変レコード。更新は新バージョンの追加で表す。
CREATE TABLE skills (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug       text NOT NULL,
    version    integer NOT NULL CHECK (version >= 1),
    kind       text NOT NULL CHECK (kind IN ('standard', 'custom')),
    name       text NOT NULL,
    body       text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (slug, version)
);

CREATE TABLE sessions (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    skill_id         uuid NOT NULL REFERENCES skills (id),
    -- プロフィールの扱い(§9 Q9)は ADR-0011(proposed)。参照とスナップショットの両方を持てる列にしてある。
    profile_id       uuid REFERENCES profiles (id) ON DELETE SET NULL,
    profile_snapshot jsonb,
    model            text NOT NULL,
    status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'aborted')),
    started_at       timestamptz NOT NULL DEFAULT now(),
    ended_at         timestamptz,
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE INDEX sessions_started_at_idx ON sessions (started_at DESC);

CREATE TABLE transcript_turns (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    seq        integer NOT NULL CHECK (seq >= 0),
    speaker    text NOT NULL CHECK (speaker IN ('interviewer', 'candidate')),
    text       text NOT NULL,
    spoken_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (session_id, seq)
);

CREATE TABLE evaluations (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    scores     jsonb NOT NULL DEFAULT '[]',   -- 基準別スコア/コメント
    summary    text  NOT NULL DEFAULT '',
    method     text  NOT NULL,                -- 生成方法。案 A/B は未決定(§9 Q3)のため CHECK を付けない
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX evaluations_session_id_idx ON evaluations (session_id);

-- 録音保存(F-12)は採用未決定(§9 Q7)。採用しない場合も空のテーブルとして残る。
CREATE TABLE recordings (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    object_key text NOT NULL UNIQUE,          -- R2 のオブジェクトキー
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recordings_expires_at_idx ON recordings (expires_at);

-- +migrate Down
DROP TABLE recordings;
DROP TABLE evaluations;
DROP TABLE transcript_turns;
DROP TABLE sessions;
DROP TABLE skills;
DROP TABLE profiles;
