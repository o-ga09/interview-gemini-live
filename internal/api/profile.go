package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/store"
)

type WorkHistoryItem struct {
	Company      string   `json:"company" validate:"required"`
	Role         string   `json:"role" validate:"required"`
	From         string   `json:"from,omitempty" validate:"omitempty,yearmonth"`
	To           *string  `json:"to" validate:"omitempty,yearmonth"`
	Achievements []string `json:"achievements,omitempty"`
}

type EducationItem struct {
	School      string `json:"school" validate:"required"`
	Field       string `json:"field,omitempty"`
	GraduatedOn string `json:"graduatedOn,omitempty" validate:"omitempty,yearmonth"`
}

type Target struct {
	Company    string `json:"company,omitempty"`
	Role       string `json:"role,omitempty"`
	JobSummary string `json:"jobSummary,omitempty"`
}

// ProfileInput は PUT /api/profile の本文。面接練習に不要な項目(氏名・連絡先・住所)は持たない。
type ProfileInput struct {
	WorkHistory []WorkHistoryItem `json:"workHistory" validate:"dive"`
	Skills      []string          `json:"skills"`
	Education   []EducationItem   `json:"education" validate:"dive"`
	Target      Target            `json:"target"`
	SelfPR      string            `json:"selfPr" validate:"max=4000"`
}

// Normalize は省略された配列を空配列にする(レスポンスで null を出さない)。
func (p *ProfileInput) Normalize() {
	if p.WorkHistory == nil {
		p.WorkHistory = []WorkHistoryItem{}
	}
	if p.Skills == nil {
		p.Skills = []string{}
	}
	if p.Education == nil {
		p.Education = []EducationItem{}
	}
}

type ProfileResponse struct {
	ID string `json:"id"`
	ProfileInput
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func toStoreProfile(id string, in ProfileInput) (store.Profile, error) {
	var (
		p   = store.Profile{ID: id, SelfPR: in.SelfPR}
		err error
	)
	if p.WorkHistory, err = json.Marshal(in.WorkHistory); err != nil {
		return p, err
	}
	if p.Skills, err = json.Marshal(in.Skills); err != nil {
		return p, err
	}
	if p.Education, err = json.Marshal(in.Education); err != nil {
		return p, err
	}
	p.Target, err = json.Marshal(in.Target)
	return p, err
}

func fromStoreProfile(p store.Profile) (ProfileResponse, error) {
	out := ProfileResponse{ID: p.ID, CreatedAt: p.CreatedAt.UTC(), UpdatedAt: p.UpdatedAt.UTC()}
	out.SelfPR = p.SelfPR
	for _, f := range []struct {
		raw json.RawMessage
		dst any
	}{
		{p.WorkHistory, &out.WorkHistory}, {p.Skills, &out.Skills},
		{p.Education, &out.Education}, {p.Target, &out.Target},
	} {
		if err := json.Unmarshal(f.raw, f.dst); err != nil {
			return ProfileResponse{}, err
		}
	}
	out.Normalize()
	return out, nil
}

func (s *Server) GetProfile(c *echo.Context) error {
	p, err := s.store.FirstProfile(c.Request().Context())
	if err != nil {
		return fromStore(err, "プロフィールが未入力です。", "")
	}
	res, err := fromStoreProfile(p)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, res)
}

// PutProfile は未登録なら作成(201)、登録済みなら全置換(200)。
func (s *Server) PutProfile(c *echo.Context) error {
	var in ProfileInput
	if err := bindBody(c, &in); err != nil {
		return err
	}
	in.Normalize()
	ctx := c.Request().Context()

	cur, err := s.store.FirstProfile(ctx)
	created := false
	if errors.Is(err, store.ErrNotFound) {
		created = true
		row, cerr := toStoreProfile("", in)
		if cerr != nil {
			return cerr
		}
		cur, err = s.store.CreateProfile(ctx, row)
	} else if err == nil {
		row, cerr := toStoreProfile(cur.ID, in)
		if cerr != nil {
			return cerr
		}
		cur, err = s.store.UpdateProfile(ctx, row)
	}
	if err != nil {
		return fromStore(err, "プロフィールが見つかりません。", "プロフィールが競合しました。もう一度お試しください。")
	}
	res, err := fromStoreProfile(cur)
	if err != nil {
		return err
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	return c.JSON(status, res)
}

func (s *Server) DeleteProfile(c *echo.Context) error {
	ctx := c.Request().Context()
	p, err := s.store.FirstProfile(ctx)
	if err != nil {
		return fromStore(err, "プロフィールが未入力です。", "")
	}
	// 過去セッションのスナップショットは残す(ADR-0012)。sessions.profile_id は NULL になる。
	if err := s.store.DeleteProfile(ctx, p.ID); err != nil {
		return fromStore(err, "プロフィールが未入力です。", "")
	}
	return c.NoContent(http.StatusNoContent)
}
