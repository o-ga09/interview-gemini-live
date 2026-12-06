package api

import (
	"encoding/base64"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
)

// 応募書類(職務経歴書など)からプロフィールの下書きを作る(F-11)。
// 書類は Gemini(Vertex AI)に送って内容を取り出すだけで、**書類も結果も保存しない**。結果は画面のフォームに入り、
// 利用者が確認・修正して保存する(PUT /api/profile)。書類・結果はログに出さない(NF-9)。
const (
	// maxProfileFileBytes は書類の上限。リクエスト本文は base64(約 4/3 倍)で、本文の上限(maxBodyBytes 4 MB)に収まるようにする。
	maxProfileFileBytes = 5 << 19 // 2.5 MiB
	maxListItems        = 50
	maxSelfPRRunes      = 4000
)

// ImportProfile は書類からプロフィールの下書きを返す(保存しない)。
func (s *Server) ImportProfile(c *echo.Context) error {
	var req ImportProfileRequest
	if err := bindBody(c, &req); err != nil {
		return err
	}
	data, err := base64.StdEncoding.DecodeString(req.Data)
	if err != nil {
		return errBadRequest("data は base64 で指定してください。")
	}
	if len(data) == 0 {
		return errBadRequest("ファイルが空です。")
	}
	if len(data) > maxProfileFileBytes {
		return errBadRequest("ファイルが大きすぎます(2.5 MB まで)。")
	}
	if strings.HasPrefix(req.MimeType, "text/") && !utf8.Valid(data) {
		return errBadRequest("テキストファイルは UTF-8 で保存してください。")
	}

	draft, err := s.gemini.ExtractProfile(c.Request().Context(), gemini.ExtractProfileInput{
		Model: s.cfg.EvalModel, MimeType: req.MimeType, Data: data,
	})
	if err != nil {
		return fromGemini(err, "書類の読み取りに失敗しました。時間をおいて再試行してください。")
	}
	return c.JSON(http.StatusOK, profileFromDraft(draft))
}

// profileFromDraft はモデルの出力を、保存できる形(PUT /api/profile と同じ検証を通る)に整える。
// 必須項目が無い行は捨て、形式の違う日付は空にし、長さ・件数を制限する。モデルの出力は信用しない。
func profileFromDraft(d gemini.ProfileDraft) ProfileInput {
	out := ProfileInput{
		WorkHistory: []WorkHistoryItem{}, Skills: []string{}, Education: []EducationItem{},
		SelfPR: truncateRunes(strings.TrimSpace(d.SelfPR), maxSelfPRRunes),
		Target: Target{
			Company:    strings.TrimSpace(d.Target.Company),
			Role:       strings.TrimSpace(d.Target.Role),
			JobSummary: strings.TrimSpace(d.Target.JobSummary),
		},
	}
	for _, w := range d.WorkHistory {
		company, role := strings.TrimSpace(w.Company), strings.TrimSpace(w.Role)
		if company == "" || role == "" || len(out.WorkHistory) >= maxListItems {
			continue
		}
		item := WorkHistoryItem{Company: company, Role: role, From: yearMonthOrEmpty(w.From)}
		if w.To != nil {
			if to := yearMonthOrEmpty(*w.To); to != "" {
				item.To = &to
			}
		}
		for _, a := range w.Achievements {
			if a = strings.TrimSpace(a); a != "" && len(item.Achievements) < maxListItems {
				item.Achievements = append(item.Achievements, a)
			}
		}
		out.WorkHistory = append(out.WorkHistory, item)
	}
	for _, sk := range d.Skills {
		if sk = strings.TrimSpace(sk); sk != "" && len(out.Skills) < maxListItems {
			out.Skills = append(out.Skills, sk)
		}
	}
	for _, e := range d.Education {
		school := strings.TrimSpace(e.School)
		if school == "" || len(out.Education) >= maxListItems {
			continue
		}
		out.Education = append(out.Education, EducationItem{
			School: school, Field: strings.TrimSpace(e.Field), GraduatedOn: yearMonthOrEmpty(e.GraduatedOn),
		})
	}
	return out
}

func yearMonthOrEmpty(s string) string {
	s = strings.TrimSpace(s)
	if reYearMonth.MatchString(s) {
		return s
	}
	return ""
}

func truncateRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}
