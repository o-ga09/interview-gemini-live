package gemini_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
)

func evalInput() gemini.EvaluateInput {
	return gemini.EvaluateInput{
		Model: "eval-model", SkillName: "人事面接", MaxScore: 5,
		Criteria:   []gemini.Criterion{{Name: "志望動機", Weight: 60}, {Name: "話の構成", Weight: 40}},
		Transcript: []gemini.Turn{{Speaker: "candidate", Text: "回答です"}},
	}
}

func candidates(text string) string {
	b, _ := json.Marshal(map[string]any{"candidates": []any{map[string]any{"content": map[string]any{"parts": []any{map[string]any{"text": text}}}}}})
	return string(b)
}

func TestREST_CreateLiveToken(t *testing.T) {
	var gotPath, gotKey string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotKey = r.URL.Path, r.Header.Get("x-goog-api-key")
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(`{"name":"auth_tokens/abc"}`))
	}))
	defer srv.Close()

	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	c := gemini.NewREST("secret", srv.URL, nil)
	tok, err := c.CreateLiveToken(t.Context(), gemini.LiveTokenInput{
		Model: "live-model", SystemInstruction: "指示", NewSessionExpireTime: now.Add(time.Minute), ExpireTime: now.Add(30 * time.Minute),
		VoiceName: "Kore", LanguageCode: "ja-JP",
	})
	if err != nil || tok.Token != "auth_tokens/abc" {
		t.Fatalf("%+v %v", tok, err)
	}
	if gotPath != "/auth_tokens" || gotKey != "secret" {
		t.Errorf("path=%q key=%q", gotPath, gotKey)
	}
	if gotBody["uses"] != float64(1) || gotBody["newSessionExpireTime"] != "2026-12-05T10:01:00Z" {
		t.Errorf("body = %v", gotBody)
	}
	setup := gotBody["bidiGenerateContentSetup"].(map[string]any)
	if setup["model"] != "models/live-model" {
		t.Errorf("setup = %v", setup)
	}
	t.Run("音声・言語・指示・文字起こしをトークンに固定する", func(t *testing.T) {
		gen := setup["generationConfig"].(map[string]any)
		speech := gen["speechConfig"].(map[string]any)
		voice := speech["voiceConfig"].(map[string]any)["prebuiltVoiceConfig"].(map[string]any)
		if voice["voiceName"] != "Kore" || speech["languageCode"] != "ja-JP" || gen["responseModalities"].([]any)[0] != "AUDIO" {
			t.Errorf("generationConfig = %v", gen)
		}
		parts := setup["systemInstruction"].(map[string]any)["parts"].([]any)
		if parts[0].(map[string]any)["text"] != "指示" {
			t.Errorf("systemInstruction = %v", setup["systemInstruction"])
		}
		if _, ok := setup["inputAudioTranscription"]; !ok {
			t.Error("inputAudioTranscription が無い")
		}
		if _, ok := setup["outputAudioTranscription"]; !ok {
			t.Error("outputAudioTranscription が無い")
		}
	})
	t.Run("fieldMask は再開用の項目(sessionResumption 等)を固定しない", func(t *testing.T) {
		mask, _ := gotBody["fieldMask"].(string)
		for _, want := range []string{"model", "generationConfig.speechConfig", "systemInstruction.parts"} {
			if !strings.Contains(mask, want) {
				t.Errorf("fieldMask = %q に %q が無い", mask, want)
			}
		}
		for _, deny := range []string{"sessionResumption", "contextWindowCompression"} {
			if strings.Contains(mask, deny) {
				t.Errorf("fieldMask = %q が %q を固定している", mask, deny)
			}
		}
	})
}

func TestREST_Errors(t *testing.T) {
	tests := []struct {
		name    string
		apiKey  string
		handler http.HandlerFunc
	}{
		{"API キー未設定", "", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(candidates("{}"))) }},
		{"非 2xx(本文は返さない)", "k", func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte("secret body"))
		}},
		{"JSON でない応答", "k", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("<html>")) }},
		{"候補なし", "k", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{"candidates":[]}`)) }},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(tc.handler)
			defer srv.Close()
			c := gemini.NewREST(tc.apiKey, srv.URL, nil).WithRetryDelays()
			_, err := c.Evaluate(t.Context(), evalInput())
			if !errors.Is(err, gemini.ErrUpstream) {
				t.Fatalf("want ErrUpstream, got %v", err)
			}
			if strings.Contains(err.Error(), "secret body") {
				t.Errorf("response body leaked: %v", err)
			}
			if _, err := c.CreateLiveToken(t.Context(), gemini.LiveTokenInput{}); !errors.Is(err, gemini.ErrUpstream) {
				t.Errorf("CreateLiveToken: want ErrUpstream, got %v", err)
			}
		})
	}
}

func TestREST_Evaluate(t *testing.T) {
	tests := []struct {
		name    string
		reply   string
		wantErr bool
	}{
		{"正常", `{"scores":[{"criterion":"志望動機","score":4,"comment":"良い"},{"criterion":"話の構成","score":3.5,"comment":"普通"}],"summary":"総評"}`, false},
		{"基準の数が合わない", `{"scores":[{"criterion":"志望動機","score":4,"comment":"x"}],"summary":"s"}`, true},
		{"基準名が違う", `{"scores":[{"criterion":"志望動機","score":4,"comment":"x"},{"criterion":"別","score":3,"comment":"x"}],"summary":"s"}`, true},
		{"満点超え", `{"scores":[{"criterion":"志望動機","score":6,"comment":"x"},{"criterion":"話の構成","score":3,"comment":"x"}],"summary":"s"}`, true},
		{"負の点数", `{"scores":[{"criterion":"志望動機","score":-1,"comment":"x"},{"criterion":"話の構成","score":3,"comment":"x"}],"summary":"s"}`, true},
		{"JSON でない", `評価です`, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var gotPath string
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotPath = r.URL.Path
				_, _ = w.Write([]byte(candidates(tc.reply)))
			}))
			defer srv.Close()
			res, err := gemini.NewREST("k", srv.URL, nil).WithRetryDelays().Evaluate(t.Context(), evalInput())
			if tc.wantErr {
				if !errors.Is(err, gemini.ErrUpstream) {
					t.Fatalf("want ErrUpstream, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if gotPath != "/models/eval-model:generateContent" {
				t.Errorf("path = %q", gotPath)
			}
			if len(res.Scores) != 2 || res.Scores[1].Score != 3.5 || res.Scores[1].MaxScore != 5 || res.Summary != "総評" {
				t.Errorf("result = %+v", res)
			}
		})
	}
}

const goodEvaluation = `{"scores":[{"criterion":"志望動機","score":4,"comment":"良い"},{"criterion":"話の構成","score":3,"comment":"普通"}],"summary":"総評"}`

func TestREST_Evaluate_Request(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&body)
		_, _ = w.Write([]byte(candidates(goodEvaluation)))
	}))
	defer srv.Close()
	if _, err := gemini.NewREST("k", srv.URL, nil).Evaluate(t.Context(), evalInput()); err != nil {
		t.Fatal(err)
	}
	gen := body["generationConfig"].(map[string]any)
	if gen["responseMimeType"] != "application/json" {
		t.Errorf("generationConfig = %v", gen)
	}
	schema := gen["responseJsonSchema"].(map[string]any)
	scores := schema["properties"].(map[string]any)["scores"].(map[string]any)
	if scores["minItems"] != float64(2) || scores["maxItems"] != float64(2) {
		t.Errorf("scores schema = %v", scores)
	}
	crit := scores["items"].(map[string]any)["properties"].(map[string]any)["criterion"].(map[string]any)
	if enum := crit["enum"].([]any); len(enum) != 2 || enum[0] != "志望動機" || enum[1] != "話の構成" {
		t.Errorf("criterion enum = %v", enum)
	}
}

func TestREST_Evaluate_Retry(t *testing.T) {
	tests := []struct {
		name      string
		replies   []func(w http.ResponseWriter) // 呼び出しごとの応答。尽きたら最後を繰り返す
		wantCalls int
		wantErr   bool
	}{
		{"503 のあと成功", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(503) },
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates(goodEvaluation))) },
		}, 2, false},
		{"429 を 2 回のあと成功", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(429) },
			func(w http.ResponseWriter) { w.WriteHeader(429) },
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates(goodEvaluation))) },
		}, 3, false},
		{"壊れた出力のあと成功", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates("評価です"))) },
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates(goodEvaluation))) },
		}, 2, false},
		{"失敗が続けば再試行を使い切って失敗", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(500) },
		}, 3, true},
		{"400 は再試行しない", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(400) },
		}, 1, true},
		{"401(キー不正)は再試行しない", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(401) },
		}, 1, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				reply := tc.replies[min(calls, len(tc.replies)-1)]
				calls++
				reply(w)
			}))
			defer srv.Close()
			c := gemini.NewREST("k", srv.URL, nil).WithRetryDelays(time.Millisecond, time.Millisecond)
			res, err := c.Evaluate(t.Context(), evalInput())
			if calls != tc.wantCalls {
				t.Errorf("calls = %d, want %d", calls, tc.wantCalls)
			}
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if err != nil && !errors.Is(err, gemini.ErrUpstream) {
				t.Errorf("want ErrUpstream, got %v", err)
			}
			if err == nil && res.Summary != "総評" {
				t.Errorf("res = %+v", res)
			}
		})
	}
}

func TestREST_Evaluate_RetryStopsOnCancel(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(503)
	}))
	defer srv.Close()
	ctx, cancel := context.WithCancel(t.Context())
	c := gemini.NewREST("k", srv.URL, nil).WithRetryDelays(time.Hour)
	go func() {
		for calls.Load() == 0 {
			time.Sleep(time.Millisecond)
		}
		cancel()
	}()
	if _, err := c.Evaluate(ctx, evalInput()); !errors.Is(err, gemini.ErrUpstream) {
		t.Fatalf("want ErrUpstream, got %v", err)
	}
	if n := calls.Load(); n != 1 {
		t.Errorf("calls = %d", n)
	}
}
