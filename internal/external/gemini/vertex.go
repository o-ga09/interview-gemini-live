package gemini

import (
	"bytes"
	"context"
	"encoding/json"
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
}

// Vertex は Vertex AI の Gemini を呼ぶ Client。認証は OIDC から得たアクセストークンで行い、API キーは使わない。
type Vertex struct {
	cfg     VertexConfig
	tokens  TokenSource
	baseURL string
	hc      *http.Client
}

var _ Client = (*Vertex)(nil)

// NewVertex は Client を作る。baseURL が空なら Location に応じた公式エンドポイント、
// hc が nil ならタイムアウト付きの既定クライアント。ProjectID や認証の不足は呼び出し時に ErrUpstream を返す。
func NewVertex(cfg VertexConfig, tokens TokenSource, baseURL string, hc *http.Client) *Vertex {
	if baseURL == "" {
		baseURL = VertexBaseURL(cfg.Location)
	}
	if hc == nil {
		hc = &http.Client{Timeout: 60 * time.Second}
	}
	return &Vertex{cfg: cfg, tokens: tokens, baseURL: strings.TrimRight(baseURL, "/"), hc: hc}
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
	wsBase := c.baseURL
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
			"model":             c.modelResource(in.Model),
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

// modelResource は Live API の setup.model に渡すリソース名。
func (c *Vertex) modelResource(model string) string {
	return fmt.Sprintf("projects/%s/locations/%s/publishers/google/models/%s",
		c.cfg.ProjectID, locationOrGlobal(c.cfg.Location), strings.TrimPrefix(model, "models/"))
}

func (c *Vertex) Evaluate(ctx context.Context, in EvaluateInput) (EvaluateResult, error) {
	body := map[string]any{
		"systemInstruction": textContent(evaluationSystemPrompt),
		"contents": []any{map[string]any{
			"role":  "user",
			"parts": []any{map[string]any{"text": evaluationPrompt(in)}},
		}},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"temperature":      0.2,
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
		return EvaluateResult{}, fmt.Errorf("%w: empty response", ErrUpstream)
	}
	return parseEvaluation(res.Candidates[0].Content.Parts[0].Text, in)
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
		return fmt.Errorf("%w: request failed", ErrUpstream)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return fmt.Errorf("%w: read response", ErrUpstream)
	}
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("%w: status %d", ErrUpstream, resp.StatusCode)
	}
	if err := json.Unmarshal(data, out); err != nil {
		return fmt.Errorf("%w: decode response", ErrUpstream)
	}
	return nil
}

func textContent(s string) map[string]any {
	return map[string]any{"parts": []any{map[string]any{"text": s}}}
}
