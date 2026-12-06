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
	if err != nil {
		return p, mapErr(err)
	}
	return s.openProfile(p)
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
	if err != nil {
		return nil, err
	}
	return s.openSessions(out)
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
		opened, err := s.openSession(rows[0])
		if err != nil {
			return err
		}
		out = opened
		if len(turns) == 0 {
			return nil
		}
		batch := make([]TranscriptTurn, len(turns))
		for i, t := range turns {
			text, err := s.cipher.seal(t.Text, aadTurnsText)
			if err != nil {
				return err
			}
			batch[i] = TranscriptTurn{SessionID: id, Seq: t.Seq, Speaker: t.Speaker, Text: text, SpokenAt: t.SpokenAt}
		}
		return mapErr(tx.CreateInBatches(&batch, 500).Error)
	})
	return out, err
}

// DeleteAll はプロフィール・自作スキル・セッション(文字起こし・評価・録音メタデータを含む)を削除する。
// 標準スキルは残す。R2 上の録音オブジェクトは DB の外なので、削除した録音のオブジェクトキーを返す
// (呼び出し側が R2 から消す。キーを失うと孤立オブジェクトになるため)。
func (s *Store) DeleteAll(ctx context.Context) (objectKeys []string, err error) {
	err = s.q(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Raw(`DELETE FROM recordings RETURNING object_key`).Scan(&objectKeys).Error; err != nil {
			return err
		}
		if err := tx.Exec(`DELETE FROM sessions`).Error; err != nil {
			return err
		}
		if err := tx.Exec(`DELETE FROM skills WHERE kind = 'custom'`).Error; err != nil {
			return err
		}
		return tx.Exec(`DELETE FROM profiles`).Error
	})
	if err != nil {
		return nil, err
	}
	return objectKeys, nil
}

// SessionUsage はセッションごとの利用量の算出に必要な列だけを持つ(プロフィールのスナップショットなどは読まない)。
type SessionUsage struct {
	ID        string
	StartedAt time.Time
	EndedAt   *time.Time
	Status    string
}

// ListSessionUsage は [from, to) に開始したセッションを新しい順に最大 limit 件返す。
func (s *Store) ListSessionUsage(ctx context.Context, from, to time.Time, limit int) ([]SessionUsage, error) {
	var out []SessionUsage
	err := s.q(ctx).Table("sessions").
		Select("id, started_at, ended_at, status").
		Where("started_at >= ? AND started_at < ?", from, to).
		Order("started_at DESC, id DESC").Limit(limit).
		Scan(&out).Error
	return out, err
}

// DeleteSessionsBefore は before より前に開始したセッションを、文字起こし・評価・録音メタデータ・プロフィールの
// スナップショットごと削除する(保存期間の自動削除)。R2 上の録音オブジェクトは DB の外なので、
// 削除した録音のオブジェクトキーを返す(DeleteAll と同じ)。
func (s *Store) DeleteSessionsBefore(ctx context.Context, before time.Time) (deleted int, objectKeys []string, err error) {
	err = s.q(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Raw(`DELETE FROM recordings
			WHERE session_id IN (SELECT id FROM sessions WHERE started_at < ?)
			RETURNING object_key`, before).Scan(&objectKeys).Error; err != nil {
			return err
		}
		res := tx.Exec(`DELETE FROM sessions WHERE started_at < ?`, before)
		deleted = int(res.RowsAffected)
		return res.Error
	})
	if err != nil {
		return 0, nil, err
	}
	return deleted, objectKeys, nil
}

// GetRecordingBySession はセッションの録音を返す(無ければ ErrNotFound)。アップロード前のものも返す。
func (s *Store) GetRecordingBySession(ctx context.Context, sessionID string) (Recording, error) {
	var r Recording
	err := s.q(ctx).Take(&r, "session_id = ?", sessionID).Error
	return r, mapErr(err)
}

// MarkRecordingUploaded はアップロード完了を記録する。
func (s *Store) MarkRecordingUploaded(ctx context.Context, id string, at time.Time) (Recording, error) {
	var out []Recording
	res := s.q(ctx).Raw(`UPDATE recordings SET uploaded_at = ? WHERE id = ? RETURNING *`, at, id).Scan(&out)
	if res.Error != nil {
		return Recording{}, mapErr(res.Error)
	}
	if len(out) == 0 {
		return Recording{}, ErrNotFound
	}
	return out[0], nil
}
