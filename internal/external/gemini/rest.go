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

const defaultBaseURL = "https://generativelanguage.googleapis.com/v1beta"

// REST は Gemini API を REST で呼ぶ Client。
type REST struct {
	apiKey  string
	baseURL string
	hc      *http.Client
}

var _ Client = (*REST)(nil)

// NewREST は Client を作る。apiKey が空でも作れる(呼び出し時に ErrUpstream を返す)。
// baseURL が空なら公式エンドポイント、hc が nil ならタイムアウト付きの既定クライアント。
func NewREST(apiKey, baseURL string, hc *http.Client) *REST {
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	if hc == nil {
		hc = &http.Client{Timeout: 60 * time.Second}
	}
	return &REST{apiKey: apiKey, baseURL: strings.TrimRight(baseURL, "/"), hc: hc}
}

func (c *REST) CreateLiveToken(ctx context.Context, in LiveTokenInput) (LiveToken, error) {
	gen := map[string]any{"responseModalities": []string{"AUDIO"}}
	speech := map[string]any{}
	if in.VoiceName != "" {
		speech["voiceConfig"] = map[string]any{"prebuiltVoiceConfig": map[string]any{"voiceName": in.VoiceName}}
	}
	if in.LanguageCode != "" {
		speech["languageCode"] = in.LanguageCode
	}
	if len(speech) > 0 {
		gen["speechConfig"] = speech
	}
	body := map[string]any{
		"uses":                 1,
		"expireTime":           in.ExpireTime.UTC().Format(time.RFC3339),
		"newSessionExpireTime": in.NewSessionExpireTime.UTC().Format(time.RFC3339),
		// モデル・音声・システムインストラクションをトークンに固定し、ブラウザには渡さない(ADR-0005 案 A)。
		"bidiGenerateContentSetup": map[string]any{
			"model":                    modelName(in.Model),
			"generationConfig":         gen,
			"systemInstruction":        textContent(in.SystemInstruction),
			"inputAudioTranscription":  map[string]any{},
			"outputAudioTranscription": map[string]any{},
		},
		// fieldMask を付けないと setup 全体がトークンで固定され、クライアントが再接続時に
		// sessionResumption の handle を渡せない。固定するのは下の項目だけにし、sessionResumption と
		// contextWindowCompression はクライアントに任せる(公式 SDK の lockAdditionalFields=[] と同じ形式)。
		"fieldMask": liveLockedFields,
	}
	var res struct {
		Name string `json:"name"`
	}
	if err := c.post(ctx, c.baseURL+"/auth_tokens", body, &res); err != nil {
		return LiveToken{}, err
	}
	if res.Name == "" {
		return LiveToken{}, fmt.Errorf("%w: empty token", ErrUpstream)
	}
	return LiveToken{Token: res.Name}, nil
}

func (c *REST) Evaluate(ctx context.Context, in EvaluateInput) (EvaluateResult, error) {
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
	endpoint := c.baseURL + "/models/" + url.PathEscape(strings.TrimPrefix(in.Model, "models/")) + ":generateContent"
	if err := c.post(ctx, endpoint, body, &res); err != nil {
		return EvaluateResult{}, err
	}
	if len(res.Candidates) == 0 || len(res.Candidates[0].Content.Parts) == 0 {
		return EvaluateResult{}, fmt.Errorf("%w: empty response", ErrUpstream)
	}
	return parseEvaluation(res.Candidates[0].Content.Parts[0].Text, in)
}

// post は JSON を POST して out に読む。エラーには応答本文を含めない(個人情報や鍵の混入を避ける)。
func (c *REST) post(ctx context.Context, endpoint string, in, out any) error {
	if c.apiKey == "" {
		return fmt.Errorf("%w: GEMINI_API_KEY is not set", ErrUpstream)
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
	req.Header.Set("x-goog-api-key", c.apiKey)
	resp, err := c.hc.Do(req)
	if err != nil {
		// url.Error は URL を含むが、鍵はヘッダーなので漏れない。原因だけを残す。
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

// liveLockedFields はトークンで固定する setup のフィールド(FieldMask)。
const liveLockedFields = "model,generationConfig.responseModalities,generationConfig.speechConfig,systemInstruction.parts,inputAudioTranscription,outputAudioTranscription"

func modelName(m string) string {
	if strings.HasPrefix(m, "models/") {
		return m
	}
	return "models/" + m
}

func textContent(s string) map[string]any {
	return map[string]any{"parts": []any{map[string]any{"text": s}}}
}
