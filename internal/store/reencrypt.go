package store

import (
	"context"
	"encoding/json"

	"gorm.io/gorm"
)

// ReencryptResult は ReencryptAll が書き換えた行数(列の値が現在の鍵の暗号文になった行)。
type ReencryptResult struct {
	Profiles int `json:"profiles"`
	Sessions int `json:"sessions"`
	Turns    int `json:"turns"`
}

// ReencryptAll は個人情報列を現在の鍵で暗号化し直す(既存の平文データの移行と、鍵の更新に使う)。
// 既に現在の鍵で暗号化済みの行は触らないので、何度実行してもよい。Cipher が無ければ何もしない。
// 1 トランザクションで行うため、途中で失敗しても一部だけ書き換わることはない。
// 件数は個人利用の想定(数千行以下)で、行をメモリに載せて処理する。
func (s *Store) ReencryptAll(ctx context.Context) (ReencryptResult, error) {
	var res ReencryptResult
	if s.cipher == nil {
		return res, nil
	}
	err := s.q(ctx).Transaction(func(tx *gorm.DB) error {
		var profiles []Profile
		if err := tx.Find(&profiles).Error; err != nil {
			return err
		}
		for _, p := range profiles {
			if s.profileCurrent(p) {
				continue
			}
			plain, err := s.openProfile(p)
			if err != nil {
				return err
			}
			sealed, err := s.sealProfile(plain)
			if err != nil {
				return err
			}
			if err := tx.Exec(`UPDATE profiles SET work_history=?, skills=?, education=?, target=?, self_pr=? WHERE id=?`,
				sealed.WorkHistory, sealed.Skills, sealed.Education, sealed.Target, sealed.SelfPR, p.ID).Error; err != nil {
				return err
			}
			res.Profiles++
		}

		var snapshots []struct {
			ID              string
			ProfileSnapshot json.RawMessage
		}
		if err := tx.Raw(`SELECT id, profile_snapshot FROM sessions WHERE profile_snapshot IS NOT NULL`).Scan(&snapshots).Error; err != nil {
			return err
		}
		for _, x := range snapshots {
			if s.jsonCurrent(x.ProfileSnapshot) {
				continue
			}
			plain, err := s.cipher.openJSON(x.ProfileSnapshot, aadSessionsSnapshot)
			if err != nil {
				return err
			}
			sealed, err := s.sealSnapshot(plain)
			if err != nil {
				return err
			}
			if err := tx.Exec(`UPDATE sessions SET profile_snapshot=? WHERE id=?`, sealed, x.ID).Error; err != nil {
				return err
			}
			res.Sessions++
		}

		var turns []TranscriptTurn
		if err := tx.Find(&turns).Error; err != nil {
			return err
		}
		for _, t := range turns {
			if s.cipher.currentKey(t.Text) {
				continue
			}
			plain, err := s.cipher.open(t.Text, aadTurnsText)
			if err != nil {
				return err
			}
			sealed, err := s.cipher.seal(plain, aadTurnsText)
			if err != nil {
				return err
			}
			if err := tx.Exec(`UPDATE transcript_turns SET text=? WHERE id=?`, sealed, t.ID).Error; err != nil {
				return err
			}
			res.Turns++
		}
		return nil
	})
	if err != nil {
		return ReencryptResult{}, err
	}
	return res, nil
}

// jsonCurrent は jsonb の値が現在の鍵の暗号文か。
func (s *Store) jsonCurrent(raw json.RawMessage) bool {
	if len(raw) == 0 || raw[0] != '"' {
		return false
	}
	var str string
	return json.Unmarshal(raw, &str) == nil && s.cipher.currentKey(str)
}

// profileCurrent は暗号化対象の列がすべて現在の鍵の暗号文か。
func (s *Store) profileCurrent(p Profile) bool {
	return s.jsonCurrent(p.WorkHistory) && s.jsonCurrent(p.Skills) && s.jsonCurrent(p.Education) &&
		s.jsonCurrent(p.Target) && s.cipher.currentKey(p.SelfPR)
}
