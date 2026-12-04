// Package store は Neon(Postgres)上のリポジトリ層。スキーマは internal/db/migrations。
// 個人情報(プロフィール・文字起こし本文)を含む値をログやエラーに出さないこと(NF-9)。
package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// DBTX は *pgxpool.Pool と pgx.Tx の共通部分。
type DBTX interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Store は全リポジトリへの入口。
type Store struct{ db DBTX }

func New(db DBTX) *Store { return &Store{db: db} }

var (
	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("conflict")
)

func mapErr(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	var pe *pgconn.PgError
	if errors.As(err, &pe) && pe.Code == "23505" { // unique_violation
		return ErrConflict
	}
	return err
}

// ---- Profile ----

type Profile struct {
	ID          string          `json:"id"`
	WorkHistory json.RawMessage `json:"workHistory"`
	Skills      json.RawMessage `json:"skills"`
	Education   json.RawMessage `json:"education"`
	Target      json.RawMessage `json:"target"`
	SelfPR      string          `json:"selfPr"`
	CreatedAt   time.Time       `json:"createdAt"`
	UpdatedAt   time.Time       `json:"updatedAt"`
}

const profileCols = `id, work_history, skills, education, target, self_pr, created_at, updated_at`

func scanProfile(r pgx.Row) (Profile, error) {
	var p Profile
	err := r.Scan(&p.ID, &p.WorkHistory, &p.Skills, &p.Education, &p.Target, &p.SelfPR, &p.CreatedAt, &p.UpdatedAt)
	return p, mapErr(err)
}

func orDefault(v json.RawMessage, d string) json.RawMessage {
	if len(v) == 0 {
		return json.RawMessage(d)
	}
	return v
}

func (s *Store) CreateProfile(ctx context.Context, p Profile) (Profile, error) {
	return scanProfile(s.db.QueryRow(ctx,
		`INSERT INTO profiles (work_history, skills, education, target, self_pr)
		 VALUES ($1, $2, $3, $4, $5) RETURNING `+profileCols,
		orDefault(p.WorkHistory, "[]"), orDefault(p.Skills, "[]"), orDefault(p.Education, "[]"),
		orDefault(p.Target, "{}"), p.SelfPR))
}

func (s *Store) GetProfile(ctx context.Context, id string) (Profile, error) {
	return scanProfile(s.db.QueryRow(ctx, `SELECT `+profileCols+` FROM profiles WHERE id = $1`, id))
}

func (s *Store) UpdateProfile(ctx context.Context, p Profile) (Profile, error) {
	return scanProfile(s.db.QueryRow(ctx,
		`UPDATE profiles SET work_history=$2, skills=$3, education=$4, target=$5, self_pr=$6, updated_at=now()
		 WHERE id=$1 RETURNING `+profileCols,
		p.ID, orDefault(p.WorkHistory, "[]"), orDefault(p.Skills, "[]"), orDefault(p.Education, "[]"),
		orDefault(p.Target, "{}"), p.SelfPR))
}

// DeleteProfile はプロフィールを削除する。sessions.profile_id は NULL になる(スナップショットは残る)。
func (s *Store) DeleteProfile(ctx context.Context, id string) error {
	return requireAffected(s.db.Exec(ctx, `DELETE FROM profiles WHERE id = $1`, id))
}

func requireAffected(tag pgconn.CommandTag, err error) error {
	if err != nil {
		return mapErr(err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ---- Skill ----

type Skill struct {
	ID        string    `json:"id"`
	Slug      string    `json:"slug"`
	Version   int       `json:"version"`
	Kind      string    `json:"kind"` // standard | custom
	Name      string    `json:"name"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"createdAt"`
}

const skillCols = `id, slug, version, kind, name, body, created_at`

func scanSkill(r pgx.Row) (Skill, error) {
	var k Skill
	err := r.Scan(&k.ID, &k.Slug, &k.Version, &k.Kind, &k.Name, &k.Body, &k.CreatedAt)
	return k, mapErr(err)
}

// CreateSkillVersion は slug の次のバージョンを追加する(最初は 1)。
// 同時実行で番号が衝突した場合は ErrConflict。
func (s *Store) CreateSkillVersion(ctx context.Context, slug, kind, name, body string) (Skill, error) {
	return scanSkill(s.db.QueryRow(ctx,
		`INSERT INTO skills (slug, version, kind, name, body)
		 SELECT $1, COALESCE(MAX(version), 0) + 1, $2, $3, $4 FROM skills WHERE slug = $1
		 RETURNING `+skillCols, slug, kind, name, body))
}

func (s *Store) GetSkill(ctx context.Context, id string) (Skill, error) {
	return scanSkill(s.db.QueryRow(ctx, `SELECT `+skillCols+` FROM skills WHERE id = $1`, id))
}

func (s *Store) GetLatestSkill(ctx context.Context, slug string) (Skill, error) {
	return scanSkill(s.db.QueryRow(ctx,
		`SELECT `+skillCols+` FROM skills WHERE slug = $1 ORDER BY version DESC LIMIT 1`, slug))
}

// ListLatestSkills は slug ごとの最新バージョンを slug 順で返す。
func (s *Store) ListLatestSkills(ctx context.Context) ([]Skill, error) {
	rows, err := s.db.Query(ctx,
		`SELECT DISTINCT ON (slug) `+skillCols+` FROM skills ORDER BY slug, version DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Skill
	for rows.Next() {
		k, err := scanSkill(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, rows.Err()
}

// ---- Session ----

type Session struct {
	ID              string          `json:"id"`
	SkillID         string          `json:"skillId"`
	ProfileID       *string         `json:"profileId"`
	ProfileSnapshot json.RawMessage `json:"profileSnapshot"`
	Model           string          `json:"model"`
	Status          string          `json:"status"` // active | completed | aborted
	StartedAt       time.Time       `json:"startedAt"`
	EndedAt         *time.Time      `json:"endedAt"`
}

const sessionCols = `id, skill_id, profile_id, profile_snapshot, model, status, started_at, ended_at`

func scanSession(r pgx.Row) (Session, error) {
	var x Session
	err := r.Scan(&x.ID, &x.SkillID, &x.ProfileID, &x.ProfileSnapshot, &x.Model, &x.Status, &x.StartedAt, &x.EndedAt)
	return x, mapErr(err)
}

// CreateSession はセッションを開始する。snapshot が nil なら NULL(参照のみ)。
func (s *Store) CreateSession(ctx context.Context, skillID string, profileID *string, snapshot json.RawMessage, model string) (Session, error) {
	var snap any
	if len(snapshot) > 0 {
		snap = snapshot
	}
	return scanSession(s.db.QueryRow(ctx,
		`INSERT INTO sessions (skill_id, profile_id, profile_snapshot, model)
		 VALUES ($1, $2, $3, $4) RETURNING `+sessionCols, skillID, profileID, snap, model))
}

func (s *Store) GetSession(ctx context.Context, id string) (Session, error) {
	return scanSession(s.db.QueryRow(ctx, `SELECT `+sessionCols+` FROM sessions WHERE id = $1`, id))
}

// FinishSession は active のセッションを completed / aborted にする。
func (s *Store) FinishSession(ctx context.Context, id, status string) (Session, error) {
	return scanSession(s.db.QueryRow(ctx,
		`UPDATE sessions SET status=$2, ended_at=now() WHERE id=$1 AND status='active'
		 RETURNING `+sessionCols, id, status))
}

func (s *Store) ListSessions(ctx context.Context, limit int) ([]Session, error) {
	rows, err := s.db.Query(ctx,
		`SELECT `+sessionCols+` FROM sessions ORDER BY started_at DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Session
	for rows.Next() {
		x, err := scanSession(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

// DeleteSession はセッションと、紐づく文字起こし・評価・録音メタデータを削除する(CASCADE)。
// R2 上の録音オブジェクトは別途削除が必要。
func (s *Store) DeleteSession(ctx context.Context, id string) error {
	return requireAffected(s.db.Exec(ctx, `DELETE FROM sessions WHERE id = $1`, id))
}

// ---- TranscriptTurn ----

type TranscriptTurn struct {
	ID        int64     `json:"id"`
	SessionID string    `json:"sessionId"`
	Seq       int       `json:"seq"`
	Speaker   string    `json:"speaker"` // interviewer | candidate
	Text      string    `json:"text"`
	SpokenAt  time.Time `json:"spokenAt"`
}

// AppendTurn は発話を追加する。同じ (session, seq) の重複は ErrConflict。
func (s *Store) AppendTurn(ctx context.Context, sessionID string, seq int, speaker, text string) (TranscriptTurn, error) {
	var t TranscriptTurn
	err := s.db.QueryRow(ctx,
		`INSERT INTO transcript_turns (session_id, seq, speaker, text) VALUES ($1,$2,$3,$4)
		 RETURNING id, session_id, seq, speaker, text, spoken_at`, sessionID, seq, speaker, text).
		Scan(&t.ID, &t.SessionID, &t.Seq, &t.Speaker, &t.Text, &t.SpokenAt)
	return t, mapErr(err)
}

func (s *Store) ListTurns(ctx context.Context, sessionID string) ([]TranscriptTurn, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, session_id, seq, speaker, text, spoken_at FROM transcript_turns
		 WHERE session_id = $1 ORDER BY seq`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []TranscriptTurn
	for rows.Next() {
		var t TranscriptTurn
		if err := rows.Scan(&t.ID, &t.SessionID, &t.Seq, &t.Speaker, &t.Text, &t.SpokenAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// ---- Evaluation ----

type Evaluation struct {
	ID        string          `json:"id"`
	SessionID string          `json:"sessionId"`
	Scores    json.RawMessage `json:"scores"`
	Summary   string          `json:"summary"`
	Method    string          `json:"method"`
	CreatedAt time.Time       `json:"createdAt"`
}

func (s *Store) CreateEvaluation(ctx context.Context, e Evaluation) (Evaluation, error) {
	err := s.db.QueryRow(ctx,
		`INSERT INTO evaluations (session_id, scores, summary, method) VALUES ($1,$2,$3,$4)
		 RETURNING id, session_id, scores, summary, method, created_at`,
		e.SessionID, orDefault(e.Scores, "[]"), e.Summary, e.Method).
		Scan(&e.ID, &e.SessionID, &e.Scores, &e.Summary, &e.Method, &e.CreatedAt)
	return e, mapErr(err)
}

// LatestEvaluation はセッションの最新の評価を返す。
func (s *Store) LatestEvaluation(ctx context.Context, sessionID string) (Evaluation, error) {
	var e Evaluation
	err := s.db.QueryRow(ctx,
		`SELECT id, session_id, scores, summary, method, created_at FROM evaluations
		 WHERE session_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, sessionID).
		Scan(&e.ID, &e.SessionID, &e.Scores, &e.Summary, &e.Method, &e.CreatedAt)
	return e, mapErr(err)
}

// ---- Recording ----

type Recording struct {
	ID        string    `json:"id"`
	SessionID string    `json:"sessionId"`
	ObjectKey string    `json:"objectKey"`
	ExpiresAt time.Time `json:"expiresAt"`
	CreatedAt time.Time `json:"createdAt"`
}

func (s *Store) CreateRecording(ctx context.Context, sessionID, objectKey string, expiresAt time.Time) (Recording, error) {
	var r Recording
	err := s.db.QueryRow(ctx,
		`INSERT INTO recordings (session_id, object_key, expires_at) VALUES ($1,$2,$3)
		 RETURNING id, session_id, object_key, expires_at, created_at`, sessionID, objectKey, expiresAt).
		Scan(&r.ID, &r.SessionID, &r.ObjectKey, &r.ExpiresAt, &r.CreatedAt)
	return r, mapErr(err)
}

// ListExpiredRecordings は保存期限を過ぎた録音を返す(R2 のオブジェクト削除に使う)。
func (s *Store) ListExpiredRecordings(ctx context.Context, now time.Time) ([]Recording, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, session_id, object_key, expires_at, created_at FROM recordings
		 WHERE expires_at <= $1 ORDER BY expires_at`, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Recording
	for rows.Next() {
		var r Recording
		if err := rows.Scan(&r.ID, &r.SessionID, &r.ObjectKey, &r.ExpiresAt, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) DeleteRecording(ctx context.Context, id string) error {
	return requireAffected(s.db.Exec(ctx, `DELETE FROM recordings WHERE id = $1`, id))
}
