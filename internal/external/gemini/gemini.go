// Package gemini は Gemini API(REST)のクライアント。エフェメラルトークンの発行と評価生成を担う。
// プロンプト・文字起こし・システムインストラクションは個人情報を含みうるため、ログやエラーに出さない(NF-9)。
package gemini

import (
	"context"
	"errors"
	"time"
)

//go:generate moq -out mock/client_mock.go -pkg mock . Client

// ErrUpstream は Gemini API の呼び出し失敗(未設定・通信失敗・非 2xx・解釈できない応答)を表す。
var ErrUpstream = errors.New("gemini upstream error")

// Client は API ハンドラが使う Gemini の操作。
type Client interface {
	// CreateLiveToken は Live API 用のエフェメラルトークンを発行する(uses: 1、モデルと設定を固定)。
	CreateLiveToken(ctx context.Context, in LiveTokenInput) (LiveToken, error)
	// Evaluate は文字起こしを評価基準で採点する。
	Evaluate(ctx context.Context, in EvaluateInput) (EvaluateResult, error)
}

type LiveTokenInput struct {
	Model             string
	SystemInstruction string
	// VoiceName は Live API の prebuilt voice 名(例: Kore)。空なら API の既定。
	VoiceName string
	// LanguageCode は BCP-47(例: ja-JP)。空なら指定しない。
	LanguageCode string
	// NewSessionExpireTime は新規接続の期限(発行後 1 分程度)。
	NewSessionExpireTime time.Time
	// ExpireTime はトークン自体の期限(メッセージ送信可能な時間)。
	ExpireTime time.Time
}

type LiveToken struct {
	// Token は auth_tokens の name。Live API の access_token に渡す。
	Token string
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
