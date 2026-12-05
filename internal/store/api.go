package store

// HTTP API(internal/api)のために追加したクエリ。

import (
	"context"
	"time"

	"gorm.io/gorm"
)

// FirstProfile は唯一のプロフィールを返す(個人利用のため 1 件。無ければ ErrNotFound)。
func (s *Store) FirstProfile(ctx context.Context) (Profile, error) {
	var p Profile
	err := s.q(ctx).Order("created_at, id").Take(&p).Error
	return p, mapErr(err)
}

// DeleteSkillSlug は slug の全バージョンを削除する。セッションから参照されていれば ErrConflict(何も消えない)。
// 1 文の DELETE なので全か無かで実行される。
func (s *Store) DeleteSkillSlug(ctx context.Context, slug string) error {
	return requireAffected(s.q(ctx).Delete(&Skill{}, "slug = ?", slug))
}

// SessionCursor は一覧(started_at DESC, id DESC)の続きの位置。
type SessionCursor struct {
	StartedAt time.Time
	ID        string
}

// ListSessionsPage はセッションを新しい順に最大 limit 件返す。cur が非 nil ならその位置より後ろ。
func (s *Store) ListSessionsPage(ctx context.Context, limit int, cur *SessionCursor) ([]Session, error) {
	q := s.q(ctx).Order("started_at DESC, id DESC").Limit(limit)
	if cur != nil {
		q = q.Where("(started_at, id) < (?, ?)", cur.StartedAt, cur.ID)
	}
	var out []Session
	err := q.Find(&out).Error
	return out, err
}

// SaveTranscript は active のセッションを終了状態にし、文字起こしを保存する(1 トランザクション)。
// セッションが無ければ ErrNotFound、active でなければ ErrConflict、seq が重複していれば ErrConflict。
func (s *Store) SaveTranscript(ctx context.Context, id, status string, endedAt time.Time, turns []TranscriptTurn) (Session, error) {
	var out Session
	err := s.q(ctx).Transaction(func(tx *gorm.DB) error {
		var rows []Session
		res := tx.Raw(
			`UPDATE sessions SET status=?, ended_at=? WHERE id=? AND status='active' RETURNING *`,
			status, endedAt, id).Scan(&rows)
		if res.Error != nil {
			return mapErr(res.Error)
		}
		if len(rows) == 0 {
			// 存在しないのか、active でないのかを区別する。
			var cur Session
			if err := tx.Take(&cur, "id = ?", id).Error; err != nil {
				return mapErr(err)
			}
			return ErrConflict
		}
		out = rows[0]
		if len(turns) == 0 {
			return nil
		}
		batch := make([]TranscriptTurn, len(turns))
		for i, t := range turns {
			batch[i] = TranscriptTurn{SessionID: id, Seq: t.Seq, Speaker: t.Speaker, Text: t.Text, SpokenAt: t.SpokenAt}
		}
		return mapErr(tx.CreateInBatches(&batch, 500).Error)
	})
	return out, err
}

// DeleteAll はプロフィール・自作スキル・セッション(文字起こし・評価・録音メタデータを含む)を削除する。
// 標準スキルは残す。R2 上の録音オブジェクトは別途削除が必要。
func (s *Store) DeleteAll(ctx context.Context) error {
	return s.q(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(`DELETE FROM sessions`).Error; err != nil {
			return err
		}
		if err := tx.Exec(`DELETE FROM skills WHERE kind = 'custom'`).Error; err != nil {
			return err
		}
		return tx.Exec(`DELETE FROM profiles`).Error
	})
}
