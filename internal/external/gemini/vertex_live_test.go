package gemini_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
)

func TestVertex_PrepareLive(t *testing.T) {
	tests := []struct {
		name    string
		cfg     gemini.VertexConfig
		baseURL string
		model   string
		wantURL string
		// wantModel は setup.model(リソース名)。
		wantModel string
	}{
		{"リージョン指定", gemini.VertexConfig{ProjectID: "proj", Location: "us-central1"}, "",
			"live-model", "wss://us-central1-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent",
			"projects/proj/locations/us-central1/publishers/google/models/live-model"},
		{"global と models/ 接頭辞", gemini.VertexConfig{ProjectID: "proj", Location: "global"}, "",
			"models/live-model", "wss://aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent",
			"projects/proj/locations/global/publishers/google/models/live-model"},
		{"Live 用ロケーションは Location と分けられる(評価は global、Live は us-central1)", gemini.VertexConfig{ProjectID: "proj", Location: "global", LiveLocation: "us-central1"}, "",
			"gemini-3.8-live", "wss://us-central1-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent",
			"projects/proj/locations/us-central1/publishers/google/models/gemini-3.8-live"},
		{"http のエンドポイントは ws になる", gemini.VertexConfig{ProjectID: "proj", Location: "us-central1"}, "http://127.0.0.1:9",
			"m", "ws://127.0.0.1:9/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent",
			"projects/proj/locations/us-central1/publishers/google/models/m"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			c := gemini.NewVertex(tc.cfg, fixedToken("sa-token"), tc.baseURL, nil)
			got, err := c.PrepareLive(t.Context(), gemini.LiveInput{Model: tc.model, SystemInstruction: "指示"})
			if err != nil {
				t.Fatal(err)
			}
			if got.URL != tc.wantURL || got.AccessToken != "sa-token" {
				t.Errorf("url = %q, token = %q", got.URL, got.AccessToken)
			}
			setup, _ := got.Setup["setup"].(map[string]any)
			if setup["model"] != tc.wantModel {
				t.Errorf("setup.model = %v, want %q", setup["model"], tc.wantModel)
			}
			// システムインストラクション・文字起こし・再開(sessionResumption)が setup に入っている。
			for _, k := range []string{"systemInstruction", "inputAudioTranscription", "outputAudioTranscription", "sessionResumption", "contextWindowCompression", "generationConfig"} {
				if _, ok := setup[k]; !ok {
					t.Errorf("setup lacks %s: %v", k, setup)
				}
			}
		})
	}
}

func TestVertex_PrepareLive_Errors(t *testing.T) {
	tests := []struct {
		name   string
		cfg    gemini.VertexConfig
		tokens gemini.TokenSource
	}{
		{"プロジェクト未設定", gemini.VertexConfig{}, fixedToken("t")},
		{"トークン取得に失敗", gemini.VertexConfig{ProjectID: "p"}, failingToken(errors.New("sts status 403 secret-detail"))},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := gemini.NewVertex(tc.cfg, tc.tokens, "", nil).PrepareLive(t.Context(), gemini.LiveInput{Model: "m"})
			if !errors.Is(err, gemini.ErrUpstream) {
				t.Fatalf("want ErrUpstream, got %v", err)
			}
			if strings.Contains(err.Error(), "Bearer") {
				t.Errorf("leaked: %v", err)
			}
		})
	}
}
