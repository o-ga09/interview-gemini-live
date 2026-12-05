// Package gemini は Vertex AI の Gemini(REST)のクライアント。評価生成を担う。
// 認証は Vercel の OIDC から得たアクセストークンで行い、API キーは使わない(internal/external/gcpauth)。
// プロンプト・文字起こし・システムインストラクションは個人情報を含みうるため、ログやエラーに出さない(NF-9)。
package gemini

import (
	"context"
	"errors"
)

//go:generate moq -out mock/client_mock.go -pkg mock . Client

// ErrUpstream は Gemini の呼び出し失敗(未設定・認証失敗・通信失敗・非 2xx・解釈できない応答)を表す。
var ErrUpstream = errors.New("gemini upstream error")

// Client は API ハンドラが使う Gemini の操作。
type Client interface {
	// Evaluate は文字起こしを評価基準で採点する。
	Evaluate(ctx context.Context, in EvaluateInput) (EvaluateResult, error)
}

type Criterion struct {
	Name   string
	Weight float64
}

type Turn struct {
	Speaker string // interviewer | candidate
	Text    string
}

type EvaluateInput struct {
	Model      string
	SkillName  string
	Criteria   []Criterion
	Transcript []Turn
	// MaxScore は各基準の満点。
	MaxScore float64
}

type Score struct {
	Criterion string
	Score     float64
	MaxScore  float64
	Comment   string
}

type EvaluateResult struct {
	Scores  []Score
	Summary string
}
