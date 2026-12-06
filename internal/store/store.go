// Package store は Neon(Postgres)上のリポジトリ層(GORM)。スキーマは internal/db/migrations(sql-migrate)。
// 個人情報(プロフィール・文字起こし本文)を含む値をログやエラーに出さないこと(NF-9)。
package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
)

// Store は全リポジトリへの入口。db は *gorm.DB(トランザクション内なら tx)。
type Store struct {
	db *gorm.DB
	// cipher は個人情報列の暗号化(crypt.go)。nil なら暗号化しない。
	cipher *Cipher
}

// Option は Store の任意の設定。
type Option func(*Store)

// WithCipher は個人情報列(プロフィール・文字起こし本文・スナップショット)を暗号化する。
func WithCipher(c *Cipher) Option { return func(s *Store) { s.cipher = c } }

func New(db *gorm.DB, opts ...Option) *Store {
	s := &Store{db: db}
	for _, o := range opts {
		o(s)
	}
	return s
}

var (
	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("conflict")
)

// mapErr は GORM のエラーをこのパッケージのエラーに変換する(TranslateError 有効が前提)。
func mapErr(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return ErrNotFound
	case errors.Is(err, gorm.ErrDuplicatedKey), errors.Is(err, gorm.ErrForeignKeyViolated):
		return ErrConflict
	}
	return err
}

func (s *Store) q(ctx context.Context) *gorm.DB { return s.db.WithContext(ctx) }

// requireAffected は削除・更新が 1 行以上に効いたことを確認する。
func requireAffected(res *gorm.DB) error {
	if res.Error != nil {
		return mapErr(res.Error)
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

func orDefault(v json.RawMessage, d string) json.RawMessage {
	if len(v) == 0 {
		return json.RawMessage(d)
	}
	return v
}

// 注: テーブルは sql-migrate で作る。GORM の AutoMigrate は使わない。
// DB 側で埋める列(id / 日時)は `default:` を付け、ゼロ値のとき INSERT から外して RETURNING で受け取る。

// ---- Profile ----

type Profile struct {
	ID          string          `json:"id" gorm:"primaryKey;default:gen_random_uuid()"`
	WorkHistory json.RawMessage `json:"workHistory"`
	Skills      json.RawMessage `json:"skills"`
	Education   json.RawMessage `json:"education"`
	Target      json.RawMessage `json:"target"`
	SelfPR      string          `json:"selfPr" gorm:"column:self_pr"`
	CreatedAt   time.Time       `json:"createdAt" gorm:"default:now();autoCreateTime:false"`
	UpdatedAt   time.Time       `json:"updatedAt" gorm:"default:now();autoUpdateTime:false"`
}

func (Profile) TableName() string { return "profiles" }

func (s *Store) CreateProfile(ctx context.Context, p Profile) (Profile, error) {
	row := Profile{
		WorkHistory: orDefault(p.WorkHistory, "[]"), Skills: orDefault(p.Skills, "[]"),
		Education: orDefault(p.Education, "[]"), Target: orDefault(p.Target, "{}"), SelfPR: p.SelfPR,
	}
	sealed, err := s.sealProfile(row)
	if err != nil {
		return Profile{}, err
	}
	row = sealed
	if err := s.q(ctx).Create(&row).Error; err != nil {
		return Profile{}, mapErr(err)
	}
	return s.openProfile(row)
}

func (s *Store) GetProfile(ctx context.Context, id string) (Profile, error) {
	var p Profile
	err := s.q(ctx).Take(&p, "id = ?", id).Error
	if err != nil {
		return p, mapErr(err)
	}
	return s.openProfile(p)
}

func (s *Store) UpdateProfile(ctx context.Context, p Profile) (Profile, error) {
	p, err := s.sealProfile(p)
	if err != nil {
		return Profile{}, err
	}
	var out []Profile
	res := s.q(ctx).Raw(
		`UPDATE profiles SET work_history=?, skills=?, education=?, target=?, self_pr=?, updated_at=now()
		 WHERE id=? RETURNING *`,
		orDefault(p.WorkHistory, "[]"), orDefault(p.Skills, "[]"), orDefault(p.Education, "[]"),
		orDefault(p.Target, "{}"), p.SelfPR, p.ID).Scan(&out)
	if res.Error != nil {
		return Profile{}, mapErr(res.Error)
	}
	if len(out) == 0 {
		return Profile{}, ErrNotFound
	}
	return s.openProfile(out[0])
}

// DeleteProfile はプロフィールを削除する。sessions.profile_id は NULL になる(スナップショットは残る)。
func (s *Store) DeleteProfile(ctx context.Context, id string) error {
	return requireAffected(s.q(ctx).Delete(&Profile{}, "id = ?", id))
}

// ---- Skill ----

type Skill struct {
	ID        string    `json:"id" gorm:"primaryKey;default:gen_random_uuid()"`
	Slug      string    `json:"slug"`
	Version   int       `json:"version"`
	Kind      string    `json:"kind"` // standard | custom
	Name      string    `json:"name"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"createdAt" gorm:"default:now();autoCreateTime:false"`
}

func (Skill) TableName() string { return "skills" }

// CreateSkillVersion は slug の次のバージョンを追加する(最初は 1)。
// 同時実行で番号が衝突した場合は ErrConflict。
func (s *Store) CreateSkillVersion(ctx context.Context, slug, kind, name, body string) (Skill, error) {
	var out []Skill
	res := s.q(ctx).Raw(
		`INSERT INTO skills (slug, version, kind, name, body)
		 SELECT @slug, COALESCE(MAX(version), 0) + 1, @kind, @name, @body FROM skills WHERE slug = @slug
		 RETURNING *`,
		map[string]any{"slug": slug, "kind": kind, "name": name, "body": body}).Scan(&out)
	if res.Error != nil {
		return Skill{}, mapErr(res.Error)
	}
	if len(out) == 0 {
		return Skill{}, ErrNotFound
	}
	return out[0], nil
}

func (s *Store) GetSkill(ctx context.Context, id string) (Skill, error) {
	var k Skill
	err := s.q(ctx).Take(&k, "id = ?", id).Error
	return k, mapErr(err)
}

func (s *Store) GetLatestSkill(ctx context.Context, slug string) (Skill, error) {
	var k Skill
	err := s.q(ctx).Where("slug = ?", slug).Order("version DESC").Take(&k).Error
	return k, mapErr(err)
}

// ListLatestSkills は slug ごとの最新バージョンを slug 順で返す。
func (s *Store) ListLatestSkills(ctx context.Context) ([]Skill, error) {
	var out []Skill
	err := s.q(ctx).Raw(`SELECT DISTINCT ON (slug) * FROM skills ORDER BY slug, version DESC`).Scan(&out).Error
	return out, err
}

// ---- Session ----

type Session struct {
	ID              string          `json:"id" gorm:"primaryKey;default:gen_random_uuid()"`
	SkillID         string          `json:"skillId"`
	ProfileID       *string         `json:"profileId"`
	ProfileSnapshot json.RawMessage `json:"profileSnapshot"`
	Model           string          `json:"model"`
	Status          string          `json:"status" gorm:"default:active"` // active | completed | aborted
	StartedAt       time.Time       `json:"startedAt" gorm:"default:now();autoCreateTime:false"`
	EndedAt         *time.Time      `json:"endedAt"`
}

func (Session) TableName() string { return "sessions" }

// CreateSession はセッションを開始する。snapshot が空なら NULL(参照のみ)。
func (s *Store) CreateSession(ctx context.Context, skillID string, profileID *string, snapshot json.RawMessage, model string) (Session, error) {
	row := Session{SkillID: skillID, ProfileID: profileID, Model: model}
	if len(snapshot) > 0 {
		sealed, err := s.sealSnapshot(snapshot)
		if err != nil {
			return Session{}, err
		}
		row.ProfileSnapshot = sealed
	}
	if err := s.q(ctx).Create(&row).Error; err != nil {
		return Session{}, mapErr(err)
	}
	return s.openSession(row)
}

func (s *Store) GetSession(ctx context.Context, id string) (Session, error) {
	var x Session
	err := s.q(ctx).Take(&x, "id = ?", id).Error
	if err != nil {
		return x, mapErr(err)
	}
	return s.openSession(x)
}

// FinishSession は active のセッションを completed / aborted にする。
func (s *Store) FinishSession(ctx context.Context, id, status string) (Session, error) {
	var out []Session
	res := s.q(ctx).Raw(
		`UPDATE sessions SET status=?, ended_at=now() WHERE id=? AND status='active' RETURNING *`,
		status, id).Scan(&out)
	if res.Error != nil {
		return Session{}, mapErr(res.Error)
	}
	if len(out) == 0 {
		return Session{}, ErrNotFound
	}
	return s.openSession(out[0])
}

func (s *Store) ListSessions(ctx context.Context, limit int) ([]Session, error) {
	var out []Session
	err := s.q(ctx).Order("started_at DESC").Limit(limit).Find(&out).Error
	if err != nil {
		return nil, err
	}
	return s.openSessions(out)
}

// DeleteSession はセッションと、紐づく文字起こし・評価・録音メタデータを削除する(CASCADE)。
// R2 上の録音オブジェクトは別途削除が必要。
func (s *Store) DeleteSession(ctx context.Context, id string) error {
	return requireAffected(s.q(ctx).Delete(&Session{}, "id = ?", id))
}

// ---- TranscriptTurn ----

type TranscriptTurn struct {
	ID        int64     `json:"id" gorm:"primaryKey;autoIncrement"`
	SessionID string    `json:"sessionId"`
	Seq       int       `json:"seq"`
	Speaker   string    `json:"speaker"` // interviewer | candidate
	Text      string    `json:"text"`
	SpokenAt  time.Time `json:"spokenAt" gorm:"default:now();autoCreateTime:false"`
}

func (TranscriptTurn) TableName() string { return "transcript_turns" }

// AppendTurn は発話を追加する。同じ (session, seq) の重複は ErrConflict。
func (s *Store) AppendTurn(ctx context.Context, sessionID string, seq int, speaker, text string) (TranscriptTurn, error) {
	sealedText, err := s.cipher.seal(text, aadTurnsText)
	if err != nil {
		return TranscriptTurn{}, err
	}
	row := TranscriptTurn{SessionID: sessionID, Seq: seq, Speaker: speaker, Text: sealedText}
	if err := s.q(ctx).Create(&row).Error; err != nil {
		return TranscriptTurn{}, mapErr(err)
	}
	return s.openTurn(row)
}

func (s *Store) ListTurns(ctx context.Context, sessionID string) ([]TranscriptTurn, error) {
	var out []TranscriptTurn
	err := s.q(ctx).Where("session_id = ?", sessionID).Order("seq").Find(&out).Error
	if err != nil {
		return nil, err
	}
	for i := range out {
		if out[i], err = s.openTurn(out[i]); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// ---- Evaluation ----

type Evaluation struct {
	ID        string          `json:"id" gorm:"primaryKey;default:gen_random_uuid()"`
	SessionID string          `json:"sessionId"`
	Scores    json.RawMessage `json:"scores"`
	Summary   string          `json:"summary"`
	Method    string          `json:"method"`
	CreatedAt time.Time       `json:"createdAt" gorm:"default:now();autoCreateTime:false"`
}

func (Evaluation) TableName() string { return "evaluations" }

func (s *Store) CreateEvaluation(ctx context.Context, e Evaluation) (Evaluation, error) {
	row := Evaluation{SessionID: e.SessionID, Scores: orDefault(e.Scores, "[]"), Summary: e.Summary, Method: e.Method}
	if err := s.q(ctx).Create(&row).Error; err != nil {
		return Evaluation{}, mapErr(err)
	}
	return row, nil
}

// LatestEvaluation はセッションの最新の評価を返す。
func (s *Store) LatestEvaluation(ctx context.Context, sessionID string) (Evaluation, error) {
	var e Evaluation
	err := s.q(ctx).Where("session_id = ?", sessionID).Order("created_at DESC, id DESC").Take(&e).Error
	return e, mapErr(err)
}

// ---- Recording ----

type Recording struct {
	ID          string    `json:"id" gorm:"primaryKey;default:gen_random_uuid()"`
	SessionID   string    `json:"sessionId"`
	ObjectKey   string    `json:"objectKey"`
	ExpiresAt   time.Time `json:"expiresAt"`
	ContentType string    `json:"contentType" gorm:"default:audio/webm"`
	// UploadedAt はブラウザがアップロード完了を知らせた時刻。NULL の間は再生できない。
	UploadedAt *time.Time `json:"uploadedAt"`
	CreatedAt  time.Time  `json:"createdAt" gorm:"default:now();autoCreateTime:false"`
}

func (Recording) TableName() string { return "recordings" }

func (s *Store) CreateRecording(ctx context.Context, sessionID, objectKey string, expiresAt time.Time) (Recording, error) {
	return s.CreateRecordingWithType(ctx, sessionID, objectKey, "audio/webm", expiresAt)
}

// CreateRecordingWithType は録音のメタデータを作る。1 セッションに 2 件目は ErrConflict。
func (s *Store) CreateRecordingWithType(ctx context.Context, sessionID, objectKey, contentType string, expiresAt time.Time) (Recording, error) {
	row := Recording{SessionID: sessionID, ObjectKey: objectKey, ContentType: contentType, ExpiresAt: expiresAt}
	if err := s.q(ctx).Create(&row).Error; err != nil {
		return Recording{}, mapErr(err)
	}
	return row, nil
}

// ListExpiredRecordings は保存期限を過ぎた録音を返す(R2 のオブジェクト削除に使う)。
func (s *Store) ListExpiredRecordings(ctx context.Context, now time.Time) ([]Recording, error) {
	var out []Recording
	err := s.q(ctx).Where("expires_at <= ?", now).Order("expires_at").Find(&out).Error
	return out, err
}

func (s *Store) DeleteRecording(ctx context.Context, id string) error {
	return requireAffected(s.q(ctx).Delete(&Recording{}, "id = ?", id))
}

// EnsureStandardSkill は標準スキルを DB に同期する。最新バージョンの名前・本文が一致すれば何もせず、
// 無い・内容が変わった場合は新バージョンを追加する(過去のセッションが参照するバージョンは残る)。
// slug が自作スキルに使われている場合は ErrConflict。複数インスタンスの同時起動で重複しないよう slug ごとに排他する。
// 追加したら true を返す。
func (s *Store) EnsureStandardSkill(ctx context.Context, slug, name, body string) (added bool, err error) {
	err = s.q(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(`SELECT pg_advisory_xact_lock(hashtext(?))`, "skill:"+slug).Error; err != nil {
			return err
		}
		var cur Skill
		err := tx.Where("slug = ?", slug).Order("version DESC").Take(&cur).Error
		switch {
		case err == nil:
			if cur.Kind != "standard" {
				return ErrConflict
			}
			if cur.Name == name && cur.Body == body {
				return nil
			}
		case !errors.Is(err, gorm.ErrRecordNotFound):
			return err
		}
		res := tx.Exec(
			`INSERT INTO skills (slug, version, kind, name, body)
			 SELECT @slug, COALESCE(MAX(version), 0) + 1, 'standard', @name, @body FROM skills WHERE slug = @slug`,
			map[string]any{"slug": slug, "name": name, "body": body})
		if res.Error != nil {
			return mapErr(res.Error)
		}
		added = true
		return nil
	})
	return added, err
}
