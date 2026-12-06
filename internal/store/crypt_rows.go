package store

import "encoding/json"

// 行の暗号化・復号。暗号化する列は crypt.go の aad* を参照。Cipher が nil なら何もしない。

func (s *Store) sealProfile(p Profile) (Profile, error) {
	var err error
	if p.WorkHistory, err = s.cipher.sealJSON(p.WorkHistory, aadProfilesWorkHistory); err != nil {
		return Profile{}, err
	}
	if p.Skills, err = s.cipher.sealJSON(p.Skills, aadProfilesSkills); err != nil {
		return Profile{}, err
	}
	if p.Education, err = s.cipher.sealJSON(p.Education, aadProfilesEducation); err != nil {
		return Profile{}, err
	}
	if p.Target, err = s.cipher.sealJSON(p.Target, aadProfilesTarget); err != nil {
		return Profile{}, err
	}
	p.SelfPR, err = s.cipher.seal(p.SelfPR, aadProfilesSelfPR)
	return p, err
}

func (s *Store) openProfile(p Profile) (Profile, error) {
	var err error
	if p.WorkHistory, err = s.cipher.openJSON(p.WorkHistory, aadProfilesWorkHistory); err != nil {
		return Profile{}, err
	}
	if p.Skills, err = s.cipher.openJSON(p.Skills, aadProfilesSkills); err != nil {
		return Profile{}, err
	}
	if p.Education, err = s.cipher.openJSON(p.Education, aadProfilesEducation); err != nil {
		return Profile{}, err
	}
	if p.Target, err = s.cipher.openJSON(p.Target, aadProfilesTarget); err != nil {
		return Profile{}, err
	}
	p.SelfPR, err = s.cipher.open(p.SelfPR, aadProfilesSelfPR)
	return p, err
}

func (s *Store) sealSnapshot(snapshot json.RawMessage) (json.RawMessage, error) {
	return s.cipher.sealJSON(snapshot, aadSessionsSnapshot)
}

func (s *Store) openSession(x Session) (Session, error) {
	var err error
	x.ProfileSnapshot, err = s.cipher.openJSON(x.ProfileSnapshot, aadSessionsSnapshot)
	return x, err
}

func (s *Store) openSessions(xs []Session) ([]Session, error) {
	for i := range xs {
		var err error
		if xs[i], err = s.openSession(xs[i]); err != nil {
			return nil, err
		}
	}
	return xs, nil
}

func (s *Store) openTurn(t TranscriptTurn) (TranscriptTurn, error) {
	var err error
	t.Text, err = s.cipher.open(t.Text, aadTurnsText)
	return t, err
}
