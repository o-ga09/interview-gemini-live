package gemini

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

//go:generate moq -out mock/token_source_mock.go -pkg mock . TokenSource

// TokenSource は Vertex AI を呼ぶアクセストークンを供給する(実体は gcpauth.Source)。
type TokenSource interface {
	AccessToken(ctx context.Context) (string, error)
}

// VertexConfig は Vertex AI の接続先。
type VertexConfig struct {
	ProjectID string
	// Location は Vertex AI のロケーション(例: us-central1)。"global" はグローバルエンドポイントを使う。
	Location string
	// LiveLocation は Live API(PrepareLive)だけが使うロケーション。空なら Location。
	// Live 用のモデルは "global" に無いことがあり(例: gemini-3.8-live は us / eu / us-central1 など)、評価生成のロケーションと分けて指定できる。
	LiveLocation string
}

// Vertex は Vertex AI の Gemini を呼ぶ Client。認証は OIDC から得たアクセストークンで行い、API キーは使わない。
type Vertex struct {
	cfg     VertexConfig
	tokens  TokenSource
	baseURL string
	// baseURLFixed は baseURL を明示的に指定した(テストなど)。Live のロケーション別エンドポイントへ切り替えない。
	baseURLFixed bool
	hc           *http.Client
	// retryDelays は一時的な失敗(429 / 5xx / 通信失敗 / 壊れた出力)での再試行の待ち時間。評価生成だけが使う。
	retryDelays []time.Duration
}

var _ Client = (*Vertex)(nil)

var defaultRetryDelays = []time.Duration{time.Second, 3 * time.Second}

// errTransient は再試行で直りうる失敗の目印(ErrUpstream と一緒にラップする)。
var errTransient = errors.New("transient")

// WithRetryDelays は評価生成の再試行の待ち時間を差し替える(空なら再試行しない)。
func (c *Vertex) WithRetryDelays(d ...time.Duration) *Vertex {
	c.retryDelays = d
	return c
}

// NewVertex は Client を作る。baseURL が空なら Location に応じた公式エンドポイント、
// hc が nil ならタイムアウト付きの既定クライアント。ProjectID や認証の不足は呼び出し時に ErrUpstream を返す。
func NewVertex(cfg VertexConfig, tokens TokenSource, baseURL string, hc *http.Client) *Vertex {
	fixed := baseURL != ""
	if !fixed {
		baseURL = VertexBaseURL(cfg.Location)
	}
	if hc == nil {
		hc = &http.Client{Timeout: 60 * time.Second}
	}
	return &Vertex{cfg: cfg, tokens: tokens, baseURL: strings.TrimRight(baseURL, "/"), baseURLFixed: fixed, hc: hc, retryDelays: defaultRetryDelays}
}

// VertexBaseURL は Location に対応する Vertex AI(REST)のエンドポイント。
func VertexBaseURL(location string) string {
	if location == "" || location == "global" {
		return "https://aiplatform.googleapis.com"
	}
	return "https://" + location + "-aiplatform.googleapis.com"
}

// liveWSPath は Vertex AI の Live API(双方向ストリーミング)の WebSocket パス。
const liveWSPath = "/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent"

func (c *Vertex) PrepareLive(ctx context.Context, in LiveInput) (LiveConnection, error) {
	if c.cfg.ProjectID == "" {
		return LiveConnection{}, fmt.Errorf("%w: GCP_PROJECT_ID is not set", ErrUpstream)
	}
	token, err := c.tokens.AccessToken(ctx)
	if err != nil {
		return LiveConnection{}, fmt.Errorf("%w: %w", ErrUpstream, err)
	}
	location := c.liveLocation()
	wsBase := c.baseURL
	if !c.baseURLFixed {
		wsBase = VertexBaseURL(location)
	}
	switch {
	case strings.HasPrefix(wsBase, "https://"):
		wsBase = "wss://" + strings.TrimPrefix(wsBase, "https://")
	case strings.HasPrefix(wsBase, "http://"):
		wsBase = "ws://" + strings.TrimPrefix(wsBase, "http://")
	}
	return LiveConnection{
		URL:         wsBase + liveWSPath,
		AccessToken: token,
		Setup: map[string]any{"setup": map[string]any{
			"model":             c.modelResource(in.Model, location),
			"generationConfig":  map[string]any{"responseModalities": []string{"AUDIO"}},
			"systemInstruction": textContent(in.SystemInstruction),
			// 入出力の文字起こしを受け取り、画面表示と文字起こし保存に使う。
			"inputAudioTranscription":  map[string]any{},
			"outputAudioTranscription": map[string]any{},
			// 約 10 分ごとの切断・GoAway から、handle を使って会話を再開できるようにする。
			"sessionResumption":        map[string]any{},
			"contextWindowCompression": map[string]any{"slidingWindow": map[string]any{}},
		}},
	}, nil
}

// liveLocation は Live API のロケーション(LiveLocation が空なら Location)。
func (c *Vertex) liveLocation() string {
	if c.cfg.LiveLocation != "" {
		return c.cfg.LiveLocation
	}
	return c.cfg.Location
}

// modelResource は Live API の setup.model に渡すリソース名。
func (c *Vertex) modelResource(model, location string) string {
	return fmt.Sprintf("projects/%s/locations/%s/publishers/google/models/%s",
		c.cfg.ProjectID, locationOrGlobal(location), strings.TrimPrefix(model, "models/"))
}

// Evaluate は評価を生成する。一時的な失敗(429 / 5xx / 通信失敗 / 壊れた出力)は待ち時間を置いて再試行する。
func (c *Vertex) Evaluate(ctx context.Context, in EvaluateInput) (EvaluateResult, error) {
	for attempt := 0; ; attempt++ {
		res, err := c.evaluateOnce(ctx, in)
		if err == nil {
			return res, nil
		}
		if !errors.Is(err, errTransient) || attempt >= len(c.retryDelays) {
			return EvaluateResult{}, err
		}
		select {
		case <-ctx.Done():
			return EvaluateResult{}, err
		case <-time.After(c.retryDelays[attempt]):
		}
	}
}

func (c *Vertex) evaluateOnce(ctx context.Context, in EvaluateInput) (EvaluateResult, error) {
	body := map[string]any{
		"systemInstruction": textContent(evaluationSystemPrompt),
		"contents": []any{map[string]any{
			"role":  "user",
			"parts": []any{map[string]any{"text": evaluationPrompt(in)}},
		}},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			// 構造化出力(JSON Schema)で形を固定する。受け取った値は parseEvaluation でも検証する。
			"responseJsonSchema": evaluationSchema(in),
			"temperature":        0.2,
		},
	}
	var res struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := c.post(ctx, c.modelURL(in.Model)+":generateContent", body, &res); err != nil {
		return EvaluateResult{}, err
	}
	if len(res.Candidates) == 0 || len(res.Candidates[0].Content.Parts) == 0 {
		return EvaluateResult{}, fmt.Errorf("%w: empty response: %w", ErrUpstream, errTransient)
	}
	result, err := parseEvaluation(res.Candidates[0].Content.Parts[0].Text, in)
	if err != nil {
		// モデルの出力が壊れていた。もう一度生成すれば直りうる
		return EvaluateResult{}, fmt.Errorf("%w: %w", err, errTransient)
	}
	return result, nil
}

// modelURL は publisher モデルのリソース URL(メソッド名を除く)。
func (c *Vertex) modelURL(model string) string {
	return fmt.Sprintf("%s/v1/projects/%s/locations/%s/publishers/google/models/%s",
		c.baseURL, url.PathEscape(c.cfg.ProjectID), url.PathEscape(locationOrGlobal(c.cfg.Location)), url.PathEscape(strings.TrimPrefix(model, "models/")))
}

func locationOrGlobal(l string) string {
	if l == "" {
		return "global"
	}
	return l
}

// post は JSON を POST して out に読む。エラーには応答本文を含めない(個人情報やトークンの混入を避ける)。
func (c *Vertex) post(ctx context.Context, endpoint string, in, out any) error {
	if c.cfg.ProjectID == "" {
		return fmt.Errorf("%w: GCP_PROJECT_ID is not set", ErrUpstream)
	}
	token, err := c.tokens.AccessToken(ctx)
	if err != nil {
		// gcpauth のエラーは設定名・状態コードだけで、トークンや本文は含まない。
		return fmt.Errorf("%w: %w", ErrUpstream, err)
	}
	b, err := json.Marshal(in)
	if err != nil {
		return fmt.Errorf("%w: encode request", ErrUpstream)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(b))
	if err != nil {
		return fmt.Errorf("%w: build request", ErrUpstream)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := c.hc.Do(req)
	if err != nil {
		// url.Error は URL を含むが、トークンはヘッダーなので漏れない。原因だけを残す。
		if ctx.Err() != nil {
			return fmt.Errorf("%w: request canceled", ErrUpstream)
		}
		return fmt.Errorf("%w: request failed: %w", ErrUpstream, errTransient)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return fmt.Errorf("%w: read response: %w", ErrUpstream, errTransient)
	}
	if resp.StatusCode/100 != 2 {
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			return fmt.Errorf("%w: status %d: %w", ErrUpstream, resp.StatusCode, errTransient)
		}
		return fmt.Errorf("%w: status %d", ErrUpstream, resp.StatusCode)
	}
	if err := json.Unmarshal(data, out); err != nil {
		return fmt.Errorf("%w: decode response: %w", ErrUpstream, errTransient)
	}
	return nil
}

func textContent(s string) map[string]any {
	return map[string]any{"parts": []any{map[string]any{"text": s}}}
}
