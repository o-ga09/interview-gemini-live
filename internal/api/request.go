package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/labstack/echo/v5"
)

// maxBodyBytes はリクエスト本文の上限。Vercel Functions の本文上限(4.5 MB)より小さくする。
const maxBodyBytes = 4 << 20

// decodeBody はリクエスト本文を JSON として v に読む。未知のフィールドは拒否する
// (氏名・連絡先など、面接練習に不要な項目を受け取らない。仕様 §7.2)。
func decodeBody(c *echo.Context, v any) error {
	body := http.MaxBytesReader(c.Response(), c.Request().Body, maxBodyBytes)
	dec := json.NewDecoder(body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return errBadRequest("リクエストが大きすぎます。")
		}
		return errBadRequest("リクエストの形式が不正です。")
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return errBadRequest("リクエストの形式が不正です。")
	}
	return nil
}

var (
	reYearMonth = regexp.MustCompile(`^\d{4}-(0[1-9]|1[0-2])$`)
	reSlug      = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
	reUUID      = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

func isUUID(s string) bool { return reUUID.MatchString(s) }

func runeLen(s string) int { return utf8.RuneCountInString(s) }

// ---- skills ----

const (
	maxSkillName = 100
	maxSkillBody = 20000
)

type CreateSkillRequest struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	Body string `json:"body"`
}

func (r CreateSkillRequest) Validate() error {
	if !reSlug.MatchString(r.Slug) {
		return errBadRequest("slug は英小文字・数字・ハイフンで指定してください。")
	}
	return validateSkillText(r.Name, r.Body)
}

type UpdateSkillRequest struct {
	Name string `json:"name"`
	Body string `json:"body"`
}

func (r UpdateSkillRequest) Validate() error { return validateSkillText(r.Name, r.Body) }

func validateSkillText(name, body string) error {
	if n := runeLen(name); n < 1 || n > maxSkillName {
		return errBadRequest("name は 1〜100 文字で指定してください。")
	}
	if n := runeLen(body); n < 1 || n > maxSkillBody {
		return errBadRequest("body は 1〜20000 文字で指定してください。")
	}
	return nil
}

// ---- sessions ----

// プロフィール項目(openapi の ProfileScope)。
const (
	scopeWorkHistory = "workHistory"
	scopeSkills      = "skills"
	scopeEducation   = "education"
	scopeTarget      = "target"
	scopeSelfPR      = "selfPr"
)

var allScopes = []string{scopeWorkHistory, scopeSkills, scopeEducation, scopeTarget, scopeSelfPR}

type CreateSessionRequest struct {
	SkillID string `json:"skillId"`
	// ProfileScope: nil(省略)は全項目、空配列はプロフィールを使わない。
	ProfileScope []string `json:"profileScope"`
}

func (r CreateSessionRequest) Validate() error {
	if !isUUID(r.SkillID) {
		return errBadRequest("skillId は UUID で指定してください。")
	}
	seen := map[string]bool{}
	for _, s := range r.ProfileScope {
		if !slices.Contains(allScopes, s) || seen[s] {
			return errBadRequest("profileScope が不正です。")
		}
		seen[s] = true
	}
	return nil
}

// Scopes は使うプロフィール項目を返す。
func (r CreateSessionRequest) Scopes() []string {
	if r.ProfileScope == nil {
		return allScopes
	}
	return r.ProfileScope
}

const (
	maxTurns    = 5000
	maxTurnText = 20000
)

type TranscriptTurnInput struct {
	Seq      int       `json:"seq"`
	Speaker  string    `json:"speaker"`
	Text     string    `json:"text"`
	SpokenAt time.Time `json:"spokenAt"`
}

type SaveTranscriptRequest struct {
	Status  string                `json:"status"`
	EndedAt time.Time             `json:"endedAt"`
	Turns   []TranscriptTurnInput `json:"turns"`
}

func (r SaveTranscriptRequest) Validate() error {
	if r.Status != "completed" && r.Status != "aborted" {
		return errBadRequest("status は completed か aborted を指定してください。")
	}
	if r.EndedAt.IsZero() {
		return errBadRequest("endedAt は必須です。")
	}
	if r.Turns == nil {
		return errBadRequest("turns は必須です。")
	}
	if len(r.Turns) > maxTurns {
		return errBadRequest("turns が多すぎます。")
	}
	seen := make(map[int]bool, len(r.Turns))
	for _, t := range r.Turns {
		switch {
		case t.Seq < 0 || seen[t.Seq]:
			return errBadRequest("seq は 0 以上で重複しない連番にしてください。")
		case t.Speaker != "interviewer" && t.Speaker != "candidate":
			return errBadRequest("speaker は interviewer か candidate を指定してください。")
		case t.Text == "" || runeLen(t.Text) > maxTurnText:
			return errBadRequest("text は 1〜20000 文字で指定してください。")
		case t.SpokenAt.IsZero():
			return errBadRequest("spokenAt は必須です。")
		}
		seen[t.Seq] = true
	}
	return nil
}
