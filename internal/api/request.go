package api

import (
	"regexp"
	"time"
)

// リクエスト型。検証は validate タグ(go-playground/validator)で宣言する。

var reUUID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func isUUID(s string) bool { return reUUID.MatchString(s) }

// ---- skills ----

type ListSkillsQuery struct {
	Kind string `query:"kind" validate:"omitempty,oneof=standard custom"`
}

type CreateSkillRequest struct {
	Slug string `json:"slug" validate:"required,slug"`
	Name string `json:"name" validate:"required,max=100"`
	Body string `json:"body" validate:"required,max=20000"`
}

type UpdateSkillRequest struct {
	Name string `json:"name" validate:"required,max=100"`
	Body string `json:"body" validate:"required,max=20000"`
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
	SkillID string `json:"skillId" validate:"required,uuid"`
	// ProfileScope: nil(省略)は全項目、空配列はプロフィールを使わない。
	ProfileScope []string `json:"profileScope" validate:"omitempty,unique,dive,oneof=workHistory skills education target selfPr"`
}

// Scopes は使うプロフィール項目を返す。
func (r CreateSessionRequest) Scopes() []string {
	if r.ProfileScope == nil {
		return allScopes
	}
	return r.ProfileScope
}

type ListSessionsQuery struct {
	// Limit は省略時 20。0 などの範囲外は 400(ポインタで「未指定」と区別する)。
	Limit  *int   `query:"limit" validate:"omitempty,min=1,max=100"`
	Cursor string `query:"cursor"`
}

type TranscriptTurnInput struct {
	Seq      int       `json:"seq" validate:"min=0"`
	Speaker  string    `json:"speaker" validate:"oneof=interviewer candidate"`
	Text     string    `json:"text" validate:"required,max=20000"`
	SpokenAt time.Time `json:"spokenAt" validate:"required"`
}

type SaveTranscriptRequest struct {
	Status  string    `json:"status" validate:"oneof=completed aborted"`
	EndedAt time.Time `json:"endedAt" validate:"required"`
	// Turns は必須(空配列は可)。seq は重複不可。
	Turns []TranscriptTurnInput `json:"turns" validate:"required,max=5000,unique=Seq,dive"`
}

// ---- data ----

type DeleteAllDataQuery struct {
	Confirm string `query:"confirm" validate:"required,eq=delete-all"`
}

// ---- usage ----

type UsageQuery struct {
	// Month は "YYYY-MM"(JST)。省略時は今月。
	Month string `query:"month" validate:"omitempty,datetime=2006-01"`
}

// CreateEvaluationRequest は評価生成のリクエスト。本文は任意で、保存済みの文字起こしが無いときだけ使う。
type CreateEvaluationRequest struct {
	Turns []TranscriptTurnInput `json:"turns" validate:"omitempty,max=5000,unique=Seq,dive"`
}

// ---- skills export / import(F-13) ----

type SkillTransferItem struct {
	Slug string `json:"slug" validate:"required,slug"`
	Name string `json:"name" validate:"required,max=100"`
	Body string `json:"body" validate:"required,max=20000"`
}

// ImportSkillsRequest はエクスポートしたファイルと同じ形。
type ImportSkillsRequest struct {
	Format  string `json:"format" validate:"required,eq=interview-skills"`
	Version int    `json:"version" validate:"required,eq=1"`
	// ExportedAt はエクスポート時刻(取り込みでは使わない)。
	ExportedAt string              `json:"exportedAt" validate:"omitempty,max=40"`
	Skills     []SkillTransferItem `json:"skills" validate:"required,max=100,dive"`
}

// ---- profile import(F-11) ----

// ImportProfileRequest は応募書類のファイル。data は base64(標準)。
type ImportProfileRequest struct {
	MimeType string `json:"mimeType" validate:"required,oneof=application/pdf text/plain text/markdown"`
	Data     string `json:"data" validate:"required"`
}

// ---- recording(F-12) ----

// CreateRecordingRequest は録音のアップロードの開始。contentType はブラウザの MediaRecorder が作る形式(省略時は audio/webm)。
type CreateRecordingRequest struct {
	ContentType string `json:"contentType" validate:"omitempty,oneof=audio/webm audio/mp4 audio/ogg"`
}
